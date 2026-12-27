// Everything recorded about a repository is found by its path. After a move, the person says where
// it was, and its history, settings, working files and build checkouts are found again (#463).
import { existsSync, lstatSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { linkWorkFolder, prepareWorktreeLinks } from '../build/worktree.js'
import { worktreeLinks } from '../check/chosen.js'
import { type Config, readConfig } from '../check/config.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { count } from '../shared/count.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { git, repositoryRoots } from '../shared/git.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { realPath, storeRoot } from '../state/location.js'
import { recordMove } from '../state/repositories.js'
import { listRuns } from '../state/runs.js'
import { hasRepositoryState, moveRepo } from '../state/store.js'
import { projectDir, WORK_DIR, worktreeFolders } from '../workspace/paths.js'

const USAGE = 'wl repo moved <old-path> [--json]'

export const repoCommand: Command = {
  summary: 'Link the recorded work of a repository again after moving it',
  forms: [
    {
      usage: USAGE,
      schemas: ['repo-moved@1'],
      does: 'Find the recorded work again after the folder of the repository moved.',
      example: 'wl repo moved ~/old/dates',
    },
  ],
  options: { '<old-path>': 'The folder where it was.' },
  negative: 'A worktree could not be linked again.',
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub !== 'moved') throw usageError('Say where the repository was.', USAGE)
    const { values, positionals } = parse(rest, { json: { type: 'boolean' } }, USAGE, true)
    if (positionals.length !== 1) throw usageError('Give the path the repository had.', USAGE)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const from = realPath(resolve(io.cwd, positionals[0] ?? ''))
    if (from === root)
      throw new CliError(`This repository is already at ${root}.`, EXIT.refused, USAGE)
    if (existsSync(from) && repositoryRoots(from)?.main === from)
      throw new CliError(
        `${from} still holds a repository, so it did not move here.`,
        EXIT.refused,
        'work in each of the two on its own: a copy keeps its own history.',
      )
    if (used(store, root))
      throw new CliError(
        `${root} already has work or settings of its own, and the two cannot be joined.`,
        EXIT.refused,
        'run wl status --all to see the work recorded for each path.',
      )
    if (!used(store, from))
      throw new CliError(
        `Nothing is recorded for ${from}.`,
        EXIT.refused,
        'run wl status --all to see the paths with recorded work.',
      )
    recordMove(store, { from, to: root, at: new Date().toISOString() })
    moveRepo(store, from, root)
    const runs = listRuns(store, { repo: root }).length
    const { repaired, failed } = repairCheckouts(root)
    if (values.json) {
      printJson(io, 'wholeloop/repo-moved@1', { from, to: root, runs, repaired, failed })
      return failed.length ? EXIT.negative : EXIT.ok
    }
    io.out(
      [
        `Linked ${count(runs)} recorded ${runs === 1 ? 'piece' : 'pieces'} of work and the settings of ${from} to ${root}.`,
        ...repaired.map((path) => `Repaired the build checkout ${path}.`),
        ...failed.map((path) => `Could not repair ${path}. Run git worktree repair there.`),
      ].join('\n'),
    )
    return failed.length ? EXIT.negative : EXIT.ok
  },
}

const used = (store: string, root: string) =>
  listRuns(store, { repo: root }).length > 0 ||
  hasRepositoryState(store, root) ||
  existsSync(projectDir(root))

/** Git keeps the path of the repository inside each checkout, and so do the links wl made. */
function repairCheckouts(root: string) {
  const repaired: string[] = []
  const failed: string[] = []
  let config: Config | null = null
  try {
    config = readConfig(root)
  } catch {
    // wl check reports a config that cannot be read; the checkouts are repaired without it.
  }
  const holders = [join(root, WORK_DIR), join(projectDir(root), 'work')]
  for (const [index, folder] of worktreeFolders(root).entries()) {
    if (!existsSync(folder)) continue
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const checkout = join(folder, entry.name)
      if (!entry.isDirectory() || !existsSync(join(checkout, '.git'))) continue
      try {
        git(root, ['worktree', 'repair', checkout])
        linkWorkFolder(root, checkout, holders[index] ?? '')
        for (const path of worktreeLinks(config).map((name) => join(checkout, name)))
          if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() && !existsSync(path))
            rmSync(path)
        prepareWorktreeLinks(root, checkout, config)
        repaired.push(checkout)
      } catch {
        failed.push(checkout)
      }
    }
  }
  return { repaired, failed }
}
