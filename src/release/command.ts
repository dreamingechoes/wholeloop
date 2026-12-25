// wl release <slug>: record that the build's pull request was merged, and write release notes from
// what wl recorded (#89). It reads the merge; it never merges, tags or deploys anything (#88).

import { boardFor } from '../board/plan.js'
import { isBoardOffer, withoutBoardOffer } from '../board/standing.js'
import { loadRun } from '../build/context.js'
import { chainOn } from '../check/config.js'
import { buildWorktree, unmergedCommits } from '../clean/repository.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { defaultSkillInvoker, type SkillInvoker, skillInvoker } from '../cli/skill.js'
import { hostFor } from '../hosts/index.js'
import { preparationLines, repositoryHandoffs } from '../integrations/repository-skill.js'
import { namesChange, releaseOutside } from '../outcome/release.js'
import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { ownerOf, sliceOf } from '../plan/initiative.js'
import { parseSpec } from '../plan/spec.js'
import { startingRollout } from '../rollout/state.js'
import { rulesFor, rulesLines, rulesPayload } from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import {
  commitsBehind,
  currentBranch,
  defaultBranch,
  fetchBranch,
  git,
  remoteHasBranch,
} from '../shared/git.js'
import { followNext } from '../state/next.js'
import type { RunState } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRunFile, writeRunFile } from '../state/store.js'
import { deploymentLine, readDeployment } from './deployment.js'
import { readLaunch, releasePlan } from './launch.js'
import { releaseNotes } from './notes.js'
import {
  localBranch,
  type RepositoryState,
  repositoryClean,
  repositoryLines,
} from './repository.js'
import { confirmations } from './review.js'

const USAGE = 'wl release <slug or pull request> [--json]'

interface PullRequestView {
  state: string
  title: string
  url: string
  mergedAt: string | null
  mergeCommit: { oid: string } | null
  headRefOid?: string
  // Absent from older gh output or a fake; the reviewer's boxes are then unknown (#98).
  body?: string | null
}

/**
 * The change this run continues (#97), named by the title its own release notes carry, so the
 * two sets of notes read as one story. The slug stands in when those notes were never written.
 */
function earlierRelease(store: string, run: RunState) {
  if (!run.after) return null
  const earlier = listRuns(store).find((candidate) => candidate.id === run.after?.run)
  const heading = readRunFile(store, run.after.run, 'release.md')?.split('\n')[0] ?? ''
  return {
    title: heading.startsWith('# ') ? heading.slice(2) : run.after.slug,
    commit: earlier?.merge?.commit ?? null,
    decision: run.after.decision,
  }
}

/**
 * Where the repository stands after the merge (#99). The default branch is fetched first, so
 * "behind" is current; without a network the last fetch is all there is.
 */
function repositoryState(
  root: string,
  run: RunState,
  merge: NonNullable<RunState['merge']>,
  cwd: string,
): RepositoryState {
  const branch = run.branch ?? ''
  const worktree = buildWorktree(root, run)
  const base = defaultBranch(root)
  fetchBranch(root, base)
  return {
    slug: run.slug,
    worktree: worktree ? (cwd === root ? worktree.name : worktree.path) : null,
    worktreeUncommitted: worktree?.uncommitted ?? [],
    current: currentBranch(root),
    branch,
    base,
    behind: commitsBehind(root, base),
    remoteBranch: branch ? remoteHasBranch(root, branch) : null,
    localBeyond: branch ? unmergedCommits(root, branch, merge) : null,
  }
}

/**
 * What follows a release. A run that adopts a lesson is judged by whether later builds repeat
 * it, which wl lessons follows (#118), not by a success check of its own (#132).
 */
export function nextLine(
  run: Pick<RunState, 'slug' | 'lesson' | 'partOf'>,
  chain = false,
  invoke: SkillInvoker = defaultSkillInvoker,
): string {
  if (run.partOf) return followNext(chain)
  return run.lesson
    ? 'Next: wl lessons follows whether builds after this merge repeat the lesson.'
    : `Next: once the change has had time to show its effect, ${invoke('wl-learn', run.slug).command}`
}

export const releaseCommand: Command = {
  summary: 'Record a merge, and write the release notes of the change',
  usage: [USAGE],
  async run(args, io) {
    const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
    let name = positionals[0]
    // A pull request says what it is by itself, whoever built it (#591).
    if (namesChange(name)) {
      const outcome = releaseOutside(name ?? '', io, Boolean(values.json))
      if ('code' in outcome) return outcome.code
      name = outcome.slug
    }
    const context = loadRun(io, name, USAGE, { allowOutside: true })
    const { root, store, run, work } = context
    if (run.outside) {
      const outcome = releaseOutside(run.slug, io, Boolean(values.json), run)
      return 'code' in outcome ? outcome.code : EXIT.unexpected
    }
    const host = hostFor(root, io.env, run.pr?.url)
    if (!run.pr)
      throw new CliError(
        `${run.slug} has no ${host.change} yet.`,
        EXIT.refused,
        `wl pr ${run.slug}`,
      )
    host.requireAuth()
    let view: PullRequestView
    try {
      view = host.merge(run.pr)
    } catch (error) {
      const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
      throw new CliError(
        `${host.cli} could not read ${run.pr.url}${detail ? `: ${detail}` : '.'}`,
        EXIT.refused,
        `wl release ${run.slug}, once the cause is fixed.`,
      )
    }
    // Closing a pull request is the person's decision; recording it keeps wl next and wl status
    // from waiting for a merge that will not come (#149).
    if (view.state === 'CLOSED' && !view.mergedAt) {
      if (run.phase !== 'closed')
        appendEvent(store, run.id, root, {
          type: 'pr.closed',
          url: view.url,
          number: run.pr.number,
        })
      if (values.json)
        printJson(io, 'wholeloop/release@1', {
          host: host.id,
          run: run.id,
          slug: run.slug,
          url: view.url,
          closed: true,
        })
      else
        io.out(
          `${view.url} was closed without being merged. Recorded, so wl next and wl status no longer wait for it.`,
        )
      return EXIT.negative
    }
    if (view.state === 'MERGED' && (!view.mergeCommit || !view.mergedAt))
      throw new CliError(
        `${view.url} is merged, but the host did not report a verifiable merge commit and time.`,
        EXIT.refused,
        `check the merge on the code host, then run wl release ${run.slug} again.`,
      )
    if (view.state !== 'MERGED' || !view.mergeCommit || !view.mergedAt)
      throw new CliError(
        `${view.url} is still open.`,
        EXIT.refused,
        `ask the person to merge it, then run wl release ${run.slug}.`,
      )
    const merge = { commit: view.mergeCommit.oid, at: view.mergedAt }
    const head = view.headRefOid || run.pr.head
    const specText = readRunFile(store, run.id, 'spec.md') ?? ''
    const spec = parseSpec(specText)
    const checked = new Set(
      criterionLines(spec.sections.get('Acceptance criteria') ?? '')
        .filter((line) =>
          run.confirmations?.some(({ criterion, met }) => criterion === line && met),
        )
        .map((line) => parseSuccessCriterion(line)?.text),
    )
    const open = (run.lastCheck?.criteria ?? []).filter(
      (item) => item.status !== 'passed' && !checked.has(item.text),
    )
    const reviewed = confirmations(open, typeof view.body === 'string' ? view.body : null)
    const confirmed = reviewed.filter((item) => item.confirmed).map((item) => item.text)
    // Recorded once; running it again prints the same notes.
    if (!run.merge)
      appendEvent(store, run.id, root, {
        type: 'pr.merged',
        url: view.url,
        number: run.pr.number,
        commit: merge.commit,
        mergedAt: merge.at,
        ...(head ? { head } : {}),
        confirmed,
      })
    const planned = releasePlan({ root, store, run })
    const warning = planned.ignoredRollout
      ? `Ignoring the slice's Rollout section. ${planned.owner === run.partOf?.slug ? 'Initiative' : 'Scope'} ${planned.owner} owns the rollout of ${planned.rollout?.flag}.`
      : null
    const rules = rulesFor(
      work,
      io.env,
      'release',
      planned.spec.body,
      changedRulePaths(work, run.base, run.commit),
    )
    const handoffs = repositoryHandoffs(
      context,
      planned.launch.map(({ audience }) => `comms.${audience}`),
      io.env,
    )
    const launch = run.launch ?? readLaunch(view.body ?? null)
    if (launch && !run.launch) appendEvent(store, run.id, root, { type: 'release.launch', launch })
    const rollout =
      planned.rollout && !planned.inherited
        ? (run.rollout ?? startingRollout(planned.rollout.flag))
        : undefined
    if (rollout && !run.rollout)
      appendEvent(store, run.id, root, { type: 'rollout.updated', rollout })
    const runs = listRuns(store, { repo: root })
    const parent = ownerOf(run, runs)
    if (parent && !parent.rollout) {
      const initiative = releasePlan({ root, store, run: parent }).rollout
      if (initiative)
        appendEvent(store, parent.id, root, {
          type: 'rollout.updated',
          rollout: startingRollout(initiative.flag),
        })
    }
    const subject = (sha: string) => {
      try {
        return git(root, ['log', '-1', '--format=%s', sha])
      } catch {
        return '(commit not available locally)'
      }
    }
    const board = boardFor(context, runs)?.run.board
    const unconfirmed = reviewed.filter((item) => !item.confirmed)
    const written = releaseNotes({
      title: view.title,
      spec,
      run,
      launch,
      url: view.url,
      host: host.id,
      merge,
      followUps: run.buildCommits.slice(1).map((sha) => ({ sha, subject: subject(sha) })),
      earlier: earlierRelease(store, run),
      reviewed,
      slice: sliceOf(run, runs),
      board,
    })
    const notes = board?.url ? withoutBoardOffer(written) : written
    writeRunFile(store, run.id, 'release.md', notes)
    const repository = repositoryState(
      root,
      run,
      run.merge ?? { ...merge, ...(head ? { head } : {}) },
      io.cwd,
    )
    const clean = repositoryClean(repository)
    const deployment = readDeployment(root, io.env, merge.commit, view.url)
    if (deployment.state === 'pending' && !run.deploymentPending && run.phase !== 'learned')
      appendEvent(store, run.id, root, { type: 'release.deployment-pending' })
    if (deployment.state !== 'pending' && run.deploymentPending)
      appendEvent(store, run.id, root, { type: 'release.deployment-settled' })
    const invoke = skillInvoker(io.env, root)
    const chain = chainOn(root)
    const { skill, args: skillArgs } = invoke(rollout ? 'wl-rollout' : 'wl-learn', run.slug)
    const unchecked =
      launch?.checklist.filter(({ checked, text }) => !checked && !isBoardOffer(text)) ?? []
    if (values.json)
      printJson(io, 'wholeloop/release@1', {
        host: host.id,
        run: run.id,
        slug: run.slug,
        url: view.url,
        merge,
        deployment,
        ...(launch ? { launch } : {}),
        ...(rollout ? { rollout } : {}),
        ...(warning ? { warning } : {}),
        confirmed,
        ...(run.confirmations ? { confirmations: run.confirmations } : {}),
        unconfirmed: unconfirmed.map(({ text, reason }) => ({ text, reason: reason ?? null })),
        repository: {
          onMergedBranch: repository.current === repository.branch,
          behind: repository.behind,
          remoteBranch: repository.remoteBranch,
          localBranch: localBranch(repository),
          ...(clean ? { clean } : {}),
        },
        notes,
        ...rulesPayload(rules),
        ...(handoffs.length ? { handoffs } : {}),
        ...(!run.partOf && !run.lesson ? { skill, args: skillArgs } : {}),
      })
    else
      io.out(
        [
          notes.trimEnd(),
          '',
          ...rulesLines(rules),
          ...handoffs.flatMap((handoff) => preparationLines(context, handoff)),
          ...(warning ? [`Warning: ${warning}`] : []),
          ...(planned.inherited
            ? [
                `Follow the rollout of ${planned.owner === run.partOf?.slug ? 'initiative' : 'scope'} ${planned.owner} through wl next.`,
              ]
            : []),
          // Merging with a box unticked is the person's call, but it should never pass unnoticed.
          ...(unconfirmed.length
            ? [
                `Warning: ${unconfirmed.length === 1 ? '1 criterion was' : `${unconfirmed.length} criteria were`} not confirmed by the reviewer: ${unconfirmed.map((item) => item.text).join('; ')}`,
              ]
            : []),
          ...(unchecked.length
            ? [
                `Warning: before-release items left unchecked: ${unchecked.map(({ text }) => text).join(', ')}`,
              ]
            : []),
          ...(!launch && (planned.launch.length || planned.rollout)
            ? [`Warning: the merged ${host.change} has no launch notes or release checklist.`]
            : []),
          deploymentLine(deployment),
          ...repositoryLines(repository, merge.commit),
          deployment.state === 'pending'
            ? chain
              ? `Next: run wl learn ${run.slug} in this turn. It waits for the deployment.`
              : `Next: run wl learn ${run.slug} once deployment completes.`
            : rollout
              ? `Next: inspect the rollout with ${invoke('wl-rollout', run.slug).command}.`
              : nextLine(run, chain, invoke),
        ].join('\n'),
      )
    return EXIT.ok
  },
}
