// wl drop records the person's decision before a merge. Like release, it reports what the
// repository still holds so the person can decide what to remove (#177).
import { loadRun } from '../build/context.js'
import { buildWorktree, cleanPrompt } from '../clean/repository.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { hostFor } from '../hosts/index.js'
import { branchExists, currentBranch, defaultBranch, remoteHasBranch } from '../shared/git.js'
import { shellWord } from '../shared/shell.js'
import { worktreeDiscardNotice, worktreeRemoval } from '../shared/worktree-removal.js'
import type { RunState } from '../state/project.js'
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

export const dropCommand: Command = {
  summary: 'Drop work before its merge and show what it left',
  usage: [USAGE],
  async run(args, io) {
    const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
    const [slug, reason = ''] = positionals
    const why = reason.trim()
    if (!slug || !why || positionals.length !== 2)
      throw usageError('Name one run and give a quoted reason.', USAGE)
    const { root, store, run } = loadRun(io, slug, USAGE, {
      allowDropped: true,
      allowQuestion: true,
    })
    if (run.merge) throw merged(slug, true)
    const cleanup = cleanupCommands(root, run, draftToClose(root, io.env, run))
    const recorded = run.dropReason ?? why
    if (run.phase !== 'dropped')
      appendEvent(store, run.id, root, { type: 'run.dropped', reason: why })
    if (values.json)
      printJson(io, 'wholeloop/drop@1', {
        host: hostFor(root, io.env, run.pr?.url).id,
        run: run.id,
        slug,
        reason: recorded,
        cleanup,
      })
    else {
      const { uncommitted, switchBranch, clean, closeDraft, deleteRemoteBranch } = cleanup
      const commands = [switchBranch, clean, closeDraft, deleteRemoteBranch].filter(Boolean)
      io.out(
        [
          `Dropped ${slug}. Reason: ${recorded}`,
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
