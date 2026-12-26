// wl pr <slug>: push the build branch and open a draft pull request, only when the person asks
// (#11). gh and git run through execFile with explicit arguments; the body goes through a file.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { attentionBetween, otherCommits, treeChanges } from '../build/changes.js'
import { loadRun } from '../build/context.js'
import { formatCriteria } from '../build/criteria.js'
import { leavesSettingsUncommitted, verifyUsedSettings } from '../build/settings-choice.js'
import { settingsDescription } from '../build/settings-commit.js'
import { sharedSettings } from '../build/shared-settings.js'
import { CONFIG_PATH, chainOn } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { asRefusal, CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import { hostSilent } from '../hosts/answer.js'
import { hostFor } from '../hosts/index.js'
import { metricLines, metricOutput, readMetrics } from '../metrics/read.js'
import { criterionLines } from '../plan/criteria.js'
import { trackerReference } from '../plan/issue.js'
import { reservedResults } from '../plan/reserved.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import {
  actor,
  authorize,
  checkedDiff,
  decisionLine,
  policyDecides,
  proof,
  reviewedTree,
} from '../policy/decision.js'
import { activePolicy, ask, HEADLESS } from '../policy/policy.js'
import { publishedReference } from '../publication/reference.js'
import { launchForPr, type ReleaseLaunch, readLaunch } from '../release/launch.js'
import { repositoryFile } from '../rules/files.js'
import { rulesFor, rulesLines, rulesPayload } from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import { suggestedReviewers } from '../rules/ownership.js'
import { hostWait } from '../run/pull-request.js'
import { judgePull, lookAtPull, lostAnswer, record } from '../seen/record.js'
import { type ActionSeen, unusual } from '../seen/words.js'
import {
  defaultBranch,
  git,
  hasOrigin,
  isClean,
  revision,
  uncommittedPaths,
} from '../shared/git.js'
import { requireReply } from '../shared/heard.js'
import { markdownSection } from '../shared/markdown-headings.js'
import type { Heard, RehearsalResult } from '../state/events.js'
import { followNext, nextForRepository } from '../state/next.js'
import type { RunState } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun, readRunFile, writeRunFile } from '../state/store.js'
import { templateFor, templateProblemLine } from '../templates/choice.js'
import { observeBeforeChange } from './before-change.js'
import { pullRequestBody } from './body.js'
import { publishBranch, START, startBranch } from './branch.js'
import { pushBranch } from './push.js'
import { printPrStatus } from './status.js'
import { SUMMARY } from './summary.js'
import { fillTemplate, noteSection, preserveTemplateEdits, type SectionNote } from './template.js'

const USAGE =
  'wl pr <slug> [--ready [--by policy] | --update [--section "<name>" --note "<text>"]] [--no-wait] [--json]'
const STATUS = 'wl pr <slug> --status [--json]'
const GENERATED_BODY = 'pr-generated.md'
/** The chosen template a description was opened with, so its later refreshes keep that shape. */
const CHOSEN_TEMPLATE = 'pr-template.md'
type BodyNote = SectionNote & { heard: Heard; replyAt?: string }

const beforeChangeLines = (success: RehearsalResult[] | undefined) =>
  success?.length ? ['Success checks before the change:', ...formatCriteria(success).slice(1)] : []

function nextAfterPullRequest(store: string, root: string, slug: string, io: Io) {
  const next = nextForRepository(store, root, io.env)
  // The PR just opened is waiting for review. Point to wl next when it can report other work.
  const other = [next.action, ...next.also, ...next.elsewhere].some(
    (action) => action.slug && action.slug !== slug,
  )
  return other || next.more ? followNext(chainOn(root)) : ''
}

/**
 * The rehearsal that comes next when the spec has Success checks, and that its result, whatever
 * it is, goes in the reply: a session once ended with the pull request and kept a refusal to
 * itself (#269).
 */
function rehearsalLine(store: string, run: RunState): string | null {
  const success = parseSpec(readRunFile(store, run.id, 'spec.md') ?? '').sections.get(SUCCESS)
  if (!success || !criterionLines(success).length) return null
  return `Next: rehearse its Success checks with wl learn ${run.slug} --rehearse, then tell the person the result in your reply: rehearsed and passed, rehearsed and failed, or not rehearsed and why.`
}

/** The description of the build's pull request, from the base to the latest build commit. */
function buildBody(
  root: string,
  store: string,
  run: RunState,
  head: string,
  beforeChange: RehearsalResult[] | undefined,
  launch: ReleaseLaunch | null,
  template: string | null,
  env: NodeJS.ProcessEnv,
): string {
  const specText = readRunFile(store, run.id, 'spec.md') ?? ''
  const first = run.buildCommits[0] ?? head
  const build = { ...run, commit: head }
  const subject = (sha: string) => git(root, ['log', '-1', '--format=%s', sha])
  const spec = parseSpec(specText)
  const from = `${first}^`
  const { files } = treeChanges(root, from, head)
  const body = pullRequestBody({
    spec,
    specText,
    run: build,
    trackerReference:
      trackerReference(root, env, run.tracker) ??
      (run.partOf ? publishedReference(run, listRuns(store, { repo: root })) : undefined),
    beforeChange,
    launch,
    summary: readRunFile(store, run.id, SUMMARY),
    reserved: reservedResults(store, run),
    files,
    others: otherCommits(root, build, head),
    attention: attentionBetween(root, { from, to: head, files }, specText),
    setup: setupCommits(root, run.setupCommits, head),
    shared: run.setupCommits.flatMap((sha) =>
      sharedSettings(root, run, sha, listRuns(store, { repo: root })),
    ),
    followUps: run.buildCommits.slice(1).map((sha) => ({ sha, subject: subject(sha) })),
  })
  const behaviour = [spec.sections.get('Goal'), markdownSection(specText, 'Visible changes')]
    .filter(Boolean)
    .join('\n\n')
  return template ? fillTemplate(template, body, behaviour) : body
}

function refreshBody(
  root: string,
  store: string,
  run: RunState,
  head: string,
  open: { url: string; number: number; body?: string },
  io: Io,
  beforeChange: RehearsalResult[] | undefined,
  launch: ReleaseLaunch | null,
  template: string | null,
  note?: BodyNote,
): string {
  const host = hostFor(root, io.env, open.url)
  const dir = mkdtempSync(join(tmpdir(), 'wl-pr-'))
  const generated = buildBody(
    root,
    store,
    run,
    head,
    beforeChange,
    readLaunch(open.body ?? null) ?? launch,
    template,
    io.env,
  )
  const body = template
    ? preserveTemplateEdits(
        template,
        generated,
        open.body ?? '',
        readRunFile(store, run.id, GENERATED_BODY),
        note,
      )
    : generated
  try {
    const bodyFile = join(dir, 'body.md')
    writeFileSync(bodyFile, body)
    host.editBody(open.number, bodyFile)
    // Store the generated version, not the merged text: the person's edits must still differ
    // from this comparison copy during the next refresh.
    writeRunFile(store, run.id, GENERATED_BODY, generated)
  } catch (error) {
    const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
    throw new CliError(
      `${host.cli} could not update the description of ${open.url}${detail ? `: ${detail}` : '.'}`,
      EXIT.refused,
      `wl pr ${run.slug} --update, once the cause is fixed.`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return body
}

/** The setup commits wl made that are still on the branch, with their subjects. */
function setupCommits(root: string, shas: string[], head: string) {
  return shas.flatMap((sha) => {
    try {
      git(root, ['merge-base', '--is-ancestor', sha, head])
      const configAt = (revision: string) => {
        try {
          return JSON.parse(git(root, ['show', `${revision}:${CONFIG_PATH}`])) as Record<
            string,
            unknown
          >
        } catch {
          return null
        }
      }
      return [
        {
          sha,
          subject: git(root, ['log', '-1', '--format=%s', sha]),
          description: settingsDescription(configAt(`${sha}^`), configAt(sha) ?? {}),
        },
      ]
    } catch {
      return []
    }
  })
}

async function openPullRequest(args: string[], io: Io): Promise<number> {
  {
    const { values, positionals } = parse(
      args,
      {
        ready: { type: 'boolean' },
        status: { type: 'boolean' },
        update: { type: 'boolean' },
        section: { type: 'string' },
        note: { type: 'string' },
        by: { type: 'string' },
        'no-wait': { type: 'boolean' },
        json: { type: 'boolean' },
      },
      USAGE,
      true,
    )
    if (values.update && (values.ready || values.by))
      throw usageError('Update the body and mark it ready in separate commands.', USAGE)
    if (
      (values.section !== undefined || values.note !== undefined) &&
      (!values.update || !values.section?.trim() || !values.note?.trim())
    )
      throw usageError('Give --update, --section and --note together.', USAGE)
    const context = loadRun(io, positionals[0], USAGE, { allowOutside: true })
    const { root, store, run, work } = context
    const host = hostFor(root, io.env, run.pr?.url)
    if (values.status) {
      if (
        values.ready ||
        values.update ||
        values.by ||
        values.section ||
        values.note ||
        values['no-wait']
      )
        throw usageError('Use --status on its own.', STATUS)
      printPrStatus(context, io, values.json)
      return EXIT.ok
    }
    if (run.outside) {
      if (values.section || values.by)
        throw usageError('This description is edited on the code host, by a person.', USAGE)
      return publishBranch(context, io, { ready: values.ready, json: values.json })
    }
    if (!run.commit || !run.branch)
      throw new CliError(
        `${run.slug} has no committed build.`,
        EXIT.refused,
        `ask the person to finish the build with ${skillInvoker(io.env, root)('wl-build', run.slug).command}.`,
      )
    const delegated = values.ready
      ? policyDecides(values.by, context, io.env, 'ready')
      : actor(values.by)
    if (delegated && !values.ready) ask('The policy decision applies to --ready.')
    if (io.env[HEADLESS] && values.ready && !delegated)
      ask(`Marking a ${host.change} ready needs a policy decision.`)
    // Without any approval, a person still reviews before anything merges (#55).
    if (
      run.approvals === 'none' &&
      values.ready &&
      !delegated &&
      !(run.review?.tree === run.committedTree && !run.review?.findings.length)
    )
      throw new CliError(
        `This repository's approvals setting is none, so the ${host.change} stays a draft until a person reviews it.`,
        EXIT.refused,
        `ask the person to review the draft ${host.change} and mark it ready themselves.`,
      )
    // Read from the run's events, never recomputed, so a changed branch pattern cannot break it.
    const branch = run.branch
    // The build is identified by its tree, not its SHA: rewording the commit message keeps the
    // tree that passed the checks, so it is accepted; changing the content is not (#31).
    const head = revision(root, `refs/heads/${branch}`)
    const committedTree = run.committedTree ?? revision(root, `${run.commit}^{tree}`)
    if (!head || !committedTree || revision(root, `${head}^{tree}`) !== committedTree)
      throw new CliError(
        `${branch} no longer holds the build of ${run.slug} as it was committed, so wl cannot vouch for it.`,
        EXIT.refused,
        `ask the person whether to move ${branch} back to ${run.commit.slice(0, 7)}, or to open the ${host.change} by hand.`,
      )
    // The build's own checkout: with a worktree, the person's may hold changes of its own (#157).
    verifyUsedSettings(work, run)
    if (
      !isClean(work) &&
      !(
        leavesSettingsUncommitted(run) &&
        uncommittedPaths(work).every((path) => path === CONFIG_PATH)
      )
    )
      throw new CliError(
        'There are uncommitted changes.',
        EXIT.refused,
        'ask the person to commit or stash them, then run wl pr again.',
      )
    if (!hasOrigin(root))
      throw new CliError(
        'This repository has no origin remote to push to.',
        EXIT.refused,
        'ask the person to add an origin remote.',
      )
    const grant =
      delegated || io.env[HEADLESS] ? authorize(context, io, delegated ? 'ready' : 'draft') : null
    if (grant) checkedDiff(context, io, grant, committedTree)
    if (delegated && grant?.review && run.review?.tree !== committedTree) {
      const waits = hostWait(run, readRun(store, run.id), Date.now())
      if (waits) ask(waits)
    }
    const policy =
      grant && delegated
        ? proof(grant, 'ready', reviewedTree(context, committedTree, grant, io.env))
        : undefined
    const assertGrant = () => {
      if (grant && activePolicy(store, root).id !== grant.id)
        ask('The policy changed before publication.')
    }
    const withDecision = policy
      ? {
          ...run,
          policyDecisions: [
            ...(run.policyDecisions ?? []),
            { ...policy, at: new Date().toISOString() },
          ],
        }
      : run
    const launch = launchForPr(context)
    const rules = rulesFor(
      work,
      io.env,
      'pr',
      readRunFile(store, run.id, 'spec.md') ?? run.slug,
      changedRulePaths(work, run.base, head),
    )
    const choice = templateFor(work, io.env, 'pull-request')
    const opened = run.pr ? readRunFile(store, run.id, CHOSEN_TEMPLATE) : null
    // An open description keeps the shape it has. Only the repository's own file is read again.
    const settled = run.pr !== null && choice.source !== 'repository'
    const template = opened ?? (settled ? null : choice.text)
    // The work is done by now, so a template that cannot be used never keeps it from review.
    const templateProblem =
      choice.problem && !settled
        ? `${templateProblemLine('pull-request', choice)} The description uses the built-in shape.`
        : undefined
    const ownersFile = rules.find(({ kind }) => kind === 'ownership')?.file
    const owners = ownersFile ? repositoryFile(work, ownersFile) : null
    const reviewers = owners
      ? suggestedReviewers(
          owners,
          treeChanges(work, `${run.buildCommits[0] ?? head}^`, head).files.map(({ path }) => path),
        )
      : []
    const reviewerLines = reviewers.length
      ? [`Suggested reviewers: ${reviewers.join(', ')} (${ownersFile}).`]
      : []
    host.requireAuth()

    const existing = host.listOpen(branch)
    const open = existing[0]
    if (values.update && !open)
      throw new CliError(
        `There is no open ${host.change} to update.`,
        EXIT.refused,
        `run wl pr ${run.slug} to open it.`,
      )
    let bodyNote: BodyNote | undefined
    if (values.section && values.note) {
      const section = template && noteSection(template, values.section, values.note)
      if (!section)
        throw new CliError(
          'The note must name one template section and stay within its heading.',
          EXIT.refused,
          "use a unique template heading and the person's text.",
        )
      if (io.env[HEADLESS]) ask(`A ${host.change} section needs the person's words.`)
      const { heard, reply } = requireReply(readRun(store, run.id), root, io.env)
      if (heard === 'unknown')
        throw new CliError(
          "The client's records could not show that the person supplied the note.",
          EXIT.refused,
          'ask the person to run the command themselves.',
        )
      bodyNote = { section, note: values.note, heard, ...(reply ? { replyAt: reply.at } : {}) }
    }
    if (head !== run.commit)
      appendEvent(store, run.id, root, {
        type: 'build.committed',
        commit: head,
        tree: committedTree,
        reworded: true,
      })
    // A follow-up commit goes to the same pull request (#76). A rejected push does not run checks.
    const followUp = Boolean(open && run.phase === 'committed' && run.pr !== null)
    assertGrant()
    if (!open || followUp) pushBranch(root, branch)
    const beforeChange = await observeBeforeChange(
      context,
      committedTree,
      io.env,
      Boolean(values['no-wait'] || values.update),
    )
    const metrics =
      values['no-wait'] || values.update || run.merge
        ? []
        : await readMetrics(context, { when: 'baseline', cwd: work, env: io.env })
    const observation = {
      ...(policy ? { policy } : {}),
      ...(beforeChange ? { beforeChange } : {}),
      ...metricOutput(metrics),
      ...rulesPayload(rules),
      ...(reviewers.length ? { reviewers } : {}),
      ...(templateProblem ? { templateProblem } : {}),
    }
    const of = { root, store, run: run.id }
    let seen: ActionSeen | undefined
    if (open) {
      if (!run.pr) {
        appendEvent(store, run.id, root, { type: 'pr.opened', url: open.url, number: open.number })
        // Its answer was lost, and the host has just listed it.
        record(of, judgePull(open, { action: 'draft', draft: open.isDraft !== false }))
      }
      if (followUp) {
        appendEvent(store, run.id, root, {
          type: 'pr.updated',
          url: open.url,
          number: open.number,
          commit: head,
        })
      }
      // Once a build has follow-ups, the description is rebuilt so it describes the build as it
      // now stands. Running wl pr again retries it after a failure (#82).
      if (run.buildCommits.length > 1 || beforeChange || values.update) {
        open.body = refreshBody(
          root,
          store,
          run,
          head,
          open,
          io,
          beforeChange,
          launch,
          template,
          bodyNote,
        )
        if (values.update)
          appendEvent(store, run.id, root, {
            type: 'pr.body-updated',
            url: open.url,
            number: open.number,
            ...(bodyNote ?? {}),
          })
      }
      // --ready also applies to the build's own draft once it exists, so marking it ready never
      // needs gh directly (#54). On a pull request that is already ready it changes nothing.
      const marked = values.ready === true && open.isDraft === true
      // A follow-up of a ready pull request is a new decision, although the host has nothing to change.
      const again = policy !== undefined && open.isDraft === false && !run.ready
      if (marked || again) {
        try {
          assertGrant()
          if (marked) host.ready(open.number)
        } catch (error) {
          if (hostSilent(error)) lostAnswer(of, { action: 'ready', asked: 'ready for review' })
          const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
          throw new CliError(
            `${host.cli} could not mark ${open.url} ready for review${detail ? `: ${detail}` : '.'}`,
            EXIT.refused,
            `wl pr ${run.slug} --ready, once the cause is fixed.`,
          )
        }
        appendEvent(store, run.id, root, {
          type: 'pr.ready',
          url: open.url,
          number: open.number,
          ...(policy ? { policy } : {}),
        })
        if (policy)
          refreshBody(root, store, withDecision, head, open, io, beforeChange, launch, template)
        if (marked) seen = lookAtPull(of, host, open.url, { action: 'ready', draft: false, head })
        else record(of, judgePull(open, { action: 'ready', draft: false }))
      }
      const draft = marked ? false : (open.isDraft ?? null)
      if (values.json)
        printJson(io, 'wholeloop/pr@1', {
          host: host.id,
          url: open.url,
          number: open.number,
          draft,
          ...(seen ? { seen } : {}),
          existing: true,
          updated: followUp || values.update === true,
          rehearse: rehearsalLine(store, run),
          ...observation,
        })
      else
        io.out(
          [
            followUp
              ? `Pushed the follow-up ${head.slice(0, 7)} to the open ${host.change}: ${open.url}`
              : values.update
                ? `Updated the ${host.change} description: ${open.url}`
                : marked
                  ? `Marked the ${host.change} ready for review: ${open.url}`
                  : `A ${host.change} is already open${draft === false ? ' and ready for review' : draft ? ' as a draft' : ''}: ${open.url}${draft ? `\nTo mark it ready, run wl pr ${run.slug} --ready.` : ''}`,
            ...unusual(seen),
            ...(templateProblem ? [templateProblem] : []),
            ...beforeChangeLines(beforeChange),
            ...rulesLines(rules),
            ...(policy ? [decisionLine(policy)] : []),
            ...reviewerLines,
            ...metricLines(metrics),
            rehearsalLine(store, run),
            nextAfterPullRequest(store, root, run.slug, io),
          ]
            .filter(Boolean)
            .join('\n'),
        )
      return EXIT.ok
    }

    const dir = mkdtempSync(join(tmpdir(), 'wl-pr-'))
    try {
      const bodyFile = join(dir, 'body.md')
      const body = buildBody(
        root,
        store,
        withDecision,
        head,
        beforeChange,
        launch,
        template,
        io.env,
      )
      writeFileSync(bodyFile, body)
      let created: { url: string; number: number }
      assertGrant()
      try {
        created = host.create({
          draft: !values.ready,
          base: run.integrationBase ?? defaultBranch(root),
          branch,
          // The commit's subject, so a squash merge keeps the Conventional Commit line (#30).
          title: git(root, ['log', '-1', '--format=%s', head]),
          bodyFile,
        })
      } catch (error) {
        if (hostSilent(error))
          lostAnswer(of, {
            action: 'draft',
            asked: values.ready ? 'ready for review' : 'as a draft',
          })
        // The branch is already pushed. Running wl pr again pushes nothing new and retries only
        // the creation, so a failure here never leaves the person with work to undo.
        const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
        throw new CliError(
          `${branch} is pushed, but ${host.cli} could not open the ${host.change}${detail ? `: ${detail}` : '.'}`,
          EXIT.refused,
          `wl pr ${run.slug}, once the cause is fixed.`,
        )
      }
      writeRunFile(store, run.id, GENERATED_BODY, body)
      if (template !== null && choice.source !== 'repository')
        writeRunFile(store, run.id, CHOSEN_TEMPLATE, template)
      const { url, number } = created
      appendEvent(store, run.id, root, {
        type: 'pr.opened',
        url,
        number,
        ...(policy ? { policy } : {}),
      })
      seen = lookAtPull(of, host, url, { action: 'draft', draft: !values.ready, head })
      if (values.json)
        printJson(io, 'wholeloop/pr@1', {
          host: host.id,
          url,
          number,
          seen,
          draft: !values.ready,
          existing: false,
          rehearse: rehearsalLine(store, run),
          ...observation,
        })
      else
        io.out(
          [
            `Opened ${values.ready ? 'a' : 'a draft'} ${host.change}: ${url}`,
            ...unusual(seen),
            ...(templateProblem ? [templateProblem] : []),
            ...rulesLines(rules),
            ...(policy ? [decisionLine(policy)] : []),
            ...reviewerLines,
            ...beforeChangeLines(beforeChange),
            ...metricLines(metrics),
            rehearsalLine(store, run),
            nextAfterPullRequest(store, root, run.slug, io),
          ]
            .filter(Boolean)
            .join('\n'),
        )
      return EXIT.ok
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

export const prCommand: Command = {
  summary: 'Open or update a pull request, mark it ready, or read its feedback',
  usage: [USAGE, STATUS, START],
  async run(args, io) {
    try {
      return await (args[0] === 'start'
        ? startBranch(args.slice(1), io)
        : openPullRequest(args, io))
    } catch (error) {
      // A git or gh failure wl did not foresee still ends with what to do (#68).
      throw asRefusal(
        error,
        `ask the person to look at the repository's state, then run wl pr ${args[0] ?? '<slug>'} again.`,
      )
    }
  },
}
