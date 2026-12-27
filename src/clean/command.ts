// Clean up the local artifacts of a merged or dropped run, only at the person's request (#207).
import { existsSync } from 'node:fs'
import { loadRun } from '../build/context.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { branchExists, defaultBranch, git, gitWorktrees } from '../shared/git.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { worktreeDiscardNotice } from '../shared/worktree-removal.js'
import { storeRoot } from '../state/location.js'
import { appendEvent } from '../state/store.js'
import { checkoutPath } from '../workspace/paths.js'
import { cleanOldFolders } from './old-folders.js'
import {
  buildWorktree,
  canClean,
  cleanPrompt,
  deleteBranchArgs,
  preparationRunning,
  removeWorktreeArgs,
  unmergedCommits,
} from './repository.js'

const USAGE = 'wl clean <slug> [--discard] [--json]'
const FOLDERS_USAGE = 'wl clean [--old-folders] [--json]'

interface Artifact {
  kind: 'worktree' | 'branch'
  name: string
}

interface Kept extends Artifact {
  reason: string
  commits?: string[]
}

export const cleanCommand: Command = {
  summary: 'Remove the worktree and branch of a finished build, or old folders',
  forms: [
    {
      usage: USAGE,
      schemas: ['clean@1'],
      does: 'Remove the worktree and the branch of a build that merged or was dropped.',
      example: 'wl clean clear-dates',
    },
    {
      name: '--old-folders',
      usage: FOLDERS_USAGE,
      schemas: ['clean-folders@1'],
      does: 'List the working folders that an earlier place of the files left behind.',
    },
  ],
  options: {
    discard: 'Remove them although they have changes or commits that nobody merged.',
    'old-folders': 'Remove those folders. Without it, wl only lists them.',
  },
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      {
        discard: { type: 'boolean' },
        'old-folders': { type: 'boolean' },
        json: { type: 'boolean' },
      },
      USAGE,
      true,
    )
    if (!positionals.length && !values.discard)
      return cleanOldFolders(
        requireRoot(io.cwd),
        storeRoot(io.env),
        io,
        values['old-folders'] === true,
        values.json === true,
      )
    if (positionals.length !== 1 || values['old-folders'])
      throw usageError('Name one run to clean.', USAGE)
    const { root, store, run } = loadRun(io, positionals[0], USAGE, {
      allowDropped: true,
      allowOutside: true,
    })
    const { slug } = run
    const preparation = run.preparing
    const artifacts = { ...run, ...preparation }
    // A branch that a person wrote is theirs, also after its merge (#592).
    const branch = run.outside ? null : artifacts.branch
    if (preparationRunning(preparation?.pid))
      throw new CliError(
        `Setup for ${slug} is still running.`,
        EXIT.refused,
        'wait for the running build start to finish.',
      )
    if (!canClean(run) && !(preparation && values.discard))
      throw new CliError(
        `${slug} has not merged or been dropped.`,
        EXIT.refused,
        `finish the build or record a drop before running ${cleanPrompt(slug)}.`,
      )
    const worktree = buildWorktree(root, artifacts)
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
      remove(removeWorktreeArgs(worktree.path, Boolean(values.discard)), {
        kind: 'worktree',
        name: worktree.name,
      })
    } else if (artifacts.worktree && existsSync(checkoutPath(root, artifacts.worktree))) {
      kept.push({
        kind: 'worktree',
        name: artifacts.worktree,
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
      else remove(deleteBranchArgs(branch), artifact)
    }
    if (preparation && !kept.length)
      appendEvent(store, run.id, root, { type: 'build.preparation-cleared' })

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
