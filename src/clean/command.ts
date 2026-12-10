// Clean up the local artifacts of a merged or dropped run, only at the person's request (#207).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadRun } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { branchExists, defaultBranch, git, gitWorktrees } from '../shared/git.js'
import { worktreeDiscardNotice } from '../shared/worktree-removal.js'
import { buildWorktree, canClean, cleanPrompt, unmergedCommits } from './repository.js'

const USAGE = 'wl clean <slug> [--discard] [--json]'

interface Artifact {
  kind: 'worktree' | 'branch'
  name: string
}

interface Kept extends Artifact {
  reason: string
  commits?: string[]
}

export const cleanCommand: Command = {
  summary: 'Remove the local worktree and branch of a merged or dropped build',
  usage: [USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { discard: { type: 'boolean' }, json: { type: 'boolean' } },
      USAGE,
      true,
    )
    if (positionals.length !== 1) throw usageError('Name one run to clean.', USAGE)
    const { root, run } = loadRun(io, positionals[0], USAGE, { allowDropped: true })
    const { slug, branch } = run
    if (!canClean(run))
      throw new CliError(
        `${slug} has not merged or been dropped.`,
        EXIT.refused,
        `finish the build or record a drop before running ${cleanPrompt(slug)}.`,
      )
    const worktree = buildWorktree(root, run)
    if (worktree?.uncommitted.length && !values.discard)
      throw new CliError(
        worktreeDiscardNotice(worktree.uncommitted).join('\n'),
        EXIT.refused,
        `${cleanPrompt(slug, worktree.uncommitted)} removes these files.`,
      )
    const removed: Artifact[] = []
    const kept: Kept[] = []
    let refused = false
    const remove = (args: string[], artifact: Artifact) => {
      try {
        git(root, args)
        removed.push(artifact)
      } catch (error) {
        refused = true
        const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
        kept.push({ ...artifact, reason: detail || 'Git refused the removal' })
      }
    }
    if (worktree) {
      remove(['worktree', 'remove', ...(values.discard ? ['--force'] : []), '--', worktree.path], {
        kind: 'worktree',
        name: worktree.name,
      })
    } else if (run.worktree && existsSync(join(root, run.worktree))) {
      kept.push({
        kind: 'worktree',
        name: run.worktree,
        reason: 'it is no longer the build’s worktree',
      })
    }
    if (branch && branchExists(root, branch)) {
      const artifact = { kind: 'branch', name: branch } as const
      const checkedOut = gitWorktrees(root).find((tree) => tree.branch === branch)
      const beyond = run.merge ? unmergedCommits(root, branch, run.merge) : []
      if (branch === run.base || branch === defaultBranch(root))
        kept.push({ ...artifact, reason: 'it is a base branch' })
      else if (checkedOut)
        kept.push({ ...artifact, reason: `it is checked out at ${checkedOut.path}` })
      else if (!beyond) kept.push({ ...artifact, reason: 'the merge cannot be checked locally' })
      else if (beyond.length)
        kept.push({ ...artifact, reason: 'it has commits beyond the merge', commits: beyond })
      else remove(['branch', '-D', '--', branch], artifact)
    }

    if (values.json) printJson(io, 'wholeloop/clean@1', { removed, kept })
    else {
      const lines = [
        ...removed.map(({ kind, name }) =>
          kind === 'worktree' ? `Removed worktree ${name}.` : `Deleted local branch ${name}.`,
        ),
        ...kept.flatMap(({ kind, name, reason, commits }) =>
          commits
            ? [`Kept ${kind} ${name}: ${reason}:`, ...commits.map((commit) => `  ${commit}`)]
            : [`Kept ${kind} ${name}: ${reason}.`],
        ),
      ]
      io.out(lines.length ? lines.join('\n') : `Nothing to clean for ${slug}.`)
      if (refused) io.err(`Next: check what Git kept, then run ${cleanPrompt(slug)} again.`)
    }
    return refused ? EXIT.refused : EXIT.ok
  },
}
