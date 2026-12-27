// wl drop records the person's decision before a merge. Like release, it reports what the
// repository still holds so the person can decide what to remove (#177).
import { loadRun } from '../build/context.js'
import { buildWorktree, cleanPrompt } from '../clean/repository.js'
import { dropGoal, namedGoal } from '../goal/end.js'
import { hostFor } from '../hosts/index.js'
import { initiativeComplete, scopeRuns, sliceRuns } from '../plan/initiative.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { branchExists, currentBranch, defaultBranch, remoteHasBranch } from '../shared/git.js'
import { printJson } from '../shared/output.js'
import { shellWord } from '../shared/shell.js'
import { worktreeDiscardNotice, worktreeRemoval } from '../shared/worktree-removal.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { appendEvent } from '../state/store.js'

const USAGE = 'wl drop <slug> "<reason>" [--json]'

function merged(slug: string, recorded: boolean): CliError {
  return new CliError(
    `${slug} has already merged.`,
    EXIT.refused,
    recorded
      ? `to remove it, record a remove decision with wl learn ${slug}, then use wl plan start --after ${slug}.`
      : `wl release ${slug} records the merge before you can plan its removal.`,
  )
}

/** A pull request may already have merged even if wl release has not recorded it yet. */
function draftToClose(root: string, env: NodeJS.ProcessEnv, run: RunState): string | null {
  if (!run.pr) return null
  const { url } = run.pr
  const host = hostFor(root, env, url)
  host.requireAuth()
  let view: { state: string; mergedAt?: string | null; isDraft?: boolean }
  try {
    view = host.view(url, ['state', 'mergedAt', 'isDraft'])
  } catch (error) {
    const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
    throw new CliError(
      `${host.cli} could not read ${url}${detail ? `: ${detail}` : '.'}`,
      EXIT.refused,
      `check the ${host.change}, then run wl drop again.`,
    )
  }
  if (view.state === 'MERGED' || view.mergedAt) throw merged(run.slug, false)
  return view.state === 'OPEN' && view.isDraft ? host.closeDraftCommand(url) : null
}

function cleanupCommands(root: string, run: RunState, closeDraft: string | null) {
  const branch = run.branch
  const worktree = buildWorktree(root, run)
  const uncommitted = worktree?.uncommitted ?? []
  const local = branch && branchExists(root, branch)
  const remote = branch && remoteHasBranch(root, branch)
  // Git refuses to remove a checked-out branch. A draft can be closed before its remote branch
  // is removed; dropping work itself never touches any of these.
  return {
    uncommitted,
    ...(worktree ? { removeWorktree: worktreeRemoval(worktree.name, uncommitted) } : {}),
    ...(local && currentBranch(root) === branch
      ? { switchBranch: `git switch ${shellWord(defaultBranch(root))}` }
      : {}),
    ...(local ? { deleteLocalBranch: `git branch -D ${shellWord(branch)}` } : {}),
    ...(worktree || local ? { clean: cleanPrompt(run.slug, uncommitted) } : {}),
    ...(closeDraft ? { closeDraft } : {}),
    ...(remote ? { deleteRemoteBranch: `git push origin --delete ${shellWord(branch)}` } : {}),
  }
}

/** What dropping a scope leaves out, once nothing in progress and no other scope depends on it. */
function unstartedSlices(run: RunState, runs: readonly RunState[]): string[] {
  const slices = sliceRuns(run, runs)
  const unstarted = slices.filter((item) => !item.run || item.run === run)
  if (run.phase === 'dropped') return unstarted.map(({ slice }) => slice.slug)
  if (initiativeComplete(run, runs))
    throw new CliError(
      `Every slice of ${run.slug} has merged or was dropped, so there is nothing left to leave out.`,
      EXIT.refused,
      `record what the person decides with wl learn ${run.slug}.`,
    )
  const going = slices.filter(
    (item) => item.run && !item.run.merge && !['dropped', 'closed'].includes(item.run.phase),
  )
  if (going.length)
    throw new CliError(
      `${run.slug} has a slice in progress: ${going.map(({ slice }) => slice.slug).join(', ')}.`,
      EXIT.refused,
      `finish it, or drop it first with wl drop ${going[0]?.slice.slug} "<reason>".`,
    )
  const initiative = runs.find(({ id }) => id === run.scopeOf?.run)
  const waiting = initiative
    ? scopeRuns(initiative, runs).filter(
        (other) => other.scope.after?.includes(run.slug) && other.run?.phase !== 'dropped',
      )
    : []
  if (waiting.length)
    throw new CliError(
      `${waiting.map(({ scope }) => scope.slug).join(', ')} comes after ${run.slug}.`,
      EXIT.refused,
      `drop it first, or change its after in ${initiative?.slug} and approve the initiative again.`,
    )
  return unstarted.map(({ slice }) => slice.slug)
}

export const dropCommand: Command = {
  summary: 'Drop work before its merge and show what it left',
  forms: [
    {
      usage: USAGE,
      schemas: ['drop@1'],
      does: 'Leave work before its merge. It says which branch and which files stay.',
      example: 'wl drop other-languages "The new calendar solves it"',
    },
  ],
  options: { '<reason>': 'Why you leave it. wl log keeps it.' },
  async run(args, io) {
    const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
    const [slug, reason = ''] = positionals
    const why = reason.trim()
    if (!slug || !why || positionals.length !== 2)
      throw usageError('Name one run and give a quoted reason.', USAGE)
    const named = namedGoal(io, slug)
    if (named) {
      const { result, reason } = dropGoal(named, why)
      if (values.json)
        printJson(io, 'wholeloop/drop@1', {
          ...{ run: named.goal.id, slug, reason, cleanup: { uncommitted: [] } },
        })
      else io.out(`Dropped ${slug}, with ${result}. Reason: ${reason}`)
      return EXIT.ok
    }
    const { root, store, run } = loadRun(io, slug, USAGE, {
      allowDropped: true,
      allowQuestion: true,
      allowOutside: true,
    })
    if (run.merge && !run.outside) throw merged(slug, true)
    const runs = run.kind === 'initiative' ? listRuns(store, { repo: root }) : []
    const leftOut = run.scopeOf ? unstartedSlices(run, runs) : []
    const cleanup = cleanupCommands(
      root,
      // Its branch is not one that wl made, so nobody is told to delete it.
      run.outside ? { ...run, branch: null } : run,
      run.merge ? null : draftToClose(root, io.env, run),
    )
    const recorded = run.dropReason ?? why
    // Its scopes go first, so a drop that is interrupted can be repeated.
    const scopes = scopeRuns(run, runs).flatMap(({ run: scope }) =>
      scope && scope.phase !== 'dropped' && scope.phase !== 'learned' ? [scope] : [],
    )
    for (const scope of scopes)
      appendEvent(store, scope.id, root, { type: 'run.dropped', reason: why })
    if (run.phase !== 'dropped')
      appendEvent(store, run.id, root, { type: 'run.dropped', reason: why })
    if (values.json)
      printJson(io, 'wholeloop/drop@1', {
        host: hostFor(root, io.env, run.pr?.url).id,
        run: run.id,
        slug,
        reason: recorded,
        ...(leftOut.length ? { leftOut } : {}),
        ...(scopes.length ? { scopes: scopes.map((scope) => scope.slug) } : {}),
        cleanup,
      })
    else {
      const { uncommitted, switchBranch, clean, closeDraft, deleteRemoteBranch } = cleanup
      const commands = [switchBranch, clean, closeDraft, deleteRemoteBranch].filter(Boolean)
      io.out(
        [
          `Dropped ${slug}. Reason: ${recorded}`,
          ...(leftOut.length ? [`Left out: ${leftOut.join(', ')}.`] : []),
          ...(scopes.length
            ? [`Dropped with its scopes: ${scopes.map((scope) => scope.slug).join(', ')}.`]
            : []),
          ...worktreeDiscardNotice(uncommitted),
          ...(commands.length
            ? [
                'To clean up from the repository root:',
                ...commands.map((command) => `  ${command}`),
              ]
            : []),
        ].join('\n'),
      )
    }
    return EXIT.ok
  },
}
