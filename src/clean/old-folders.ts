// The folders that a repository kept in .wholeloop/ before its work moved to the person's own
// folder (#463). Nothing removes them by itself: the scripts in them can still prove a release.
import { existsSync, readdirSync, rmdirSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import { successIn } from '../learn/decision-due.js'
import { WL_FILES } from '../plan/kept.js'
import { CliError, EXIT } from '../shared/errors.js'
import { gitWorktrees } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { listRuns } from '../state/runs.js'
import { statusRuns } from '../status/runs.js'
import { keepsInRepository, WORK_DIR, WORKTREES_DIR } from '../workspace/paths.js'

const OWN = new Set([
  ...WL_FILES,
  '.gitignore',
  'brief.md',
  'problem.md',
  'feedback.md',
  'launch.md',
  'remove-flag.md',
  'spec.interrupted.md',
  'description.md',
  'commits.txt',
])
const OVER = new Set(['learned', 'closed', 'dropped', 'done', 'briefed', 'go'])

interface OldFolders {
  folders: string[]
  /** Work that still reads its files there. */
  open: { slug: string; phase: string }[]
  /** Files that wl did not write, such as the scripts of a criterion. */
  files: string[]
}

/** The old folders of a repository that no longer uses them, or null when there is none. */
export function oldFolders(store: string, root: string): OldFolders | null {
  const folders = [WORK_DIR, WORKTREES_DIR].filter((folder) => existsSync(join(root, folder)))
  if (!folders.length || keepsInRepository(root)) return null
  const work = join(root, WORK_DIR)
  const hasSuccess = successIn(store)
  const runs = listRuns(store, { repo: root })
  // The scripts of a release that nobody has learned from yet still have to run.
  const measured = (id: string) => runs.some((run) => run.id === id && hasSuccess(run))
  const open = statusRuns(runs, existsSync, hasSuccess)
    .filter(
      (run) =>
        !run.replaced &&
        existsSync(join(work, run.slug)) &&
        !OVER.has(run.phase) &&
        (run.phase !== 'released' || run.decisionDue || measured(run.id)),
    )
    .map(({ slug, phase }) => ({ slug, phase }))
  // Git still knows these checkouts, and wl status offers how to remove each one.
  const checkouts = gitWorktrees(root)
    .map(({ path }) => relative(root, path))
    .filter((path) => path.startsWith(join(WORKTREES_DIR, '/')))
  const files = folders.flatMap((folder) =>
    folder === WORKTREES_DIR
      ? readdirSync(join(root, folder))
          .filter((name) => name !== '.gitignore')
          .map((name) => join(folder, name))
      : readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
          .filter((entry) => !entry.isDirectory())
          .map((entry) => relative(root, join(entry.parentPath, entry.name)))
          .filter((path) => {
            const parts = relative(WORK_DIR, path).split('/')
            return !(parts[1] === 'prepared' || (parts.length < 3 && OWN.has(parts.at(-1) ?? '')))
          }),
  )
  return {
    folders,
    open: [
      ...open,
      ...checkouts
        .map((path) => path.slice(WORKTREES_DIR.length + 1))
        .filter((slug) => !open.some((run) => run.slug === slug))
        .map((slug) => ({ slug, phase: 'checkout' })),
    ],
    files: files.sort(),
  }
}

/** Show those folders, or remove them when it is asked for. Refuses while open work uses them. */
export function cleanOldFolders(
  root: string,
  store: string,
  io: Io,
  remove: boolean,
  json: boolean,
) {
  const found = oldFolders(store, root)
  const { folders, open, files } = found ?? { folders: [], open: [], files: [] }
  const needed = open.map(({ slug, phase }) =>
    phase === 'checkout' ? `${slug} (its build checkout is still there)` : `${slug} (${phase})`,
  )
  if (remove && open.length)
    throw new CliError(
      `Still in use: ${needed.join(', ')}.`,
      EXIT.refused,
      'finish or drop that work, and remove its checkout with wl clean <slug>.',
    )
  const removed = remove ? folders : []
  for (const folder of removed) rmSync(join(root, folder), { recursive: true })
  const parent = join(root, '.wholeloop')
  if (removed.length && !readdirSync(parent).length) rmdirSync(parent)
  if (json) {
    printJson(io, 'wholeloop/clean-folders@1', { folders, open, files, removed })
    return EXIT.ok
  }
  const names = folders.join(' and ')
  io.out(
    !folders.length
      ? 'There is no old work folder to clean here. To clean one build, name it: wl clean <slug>.'
      : remove
        ? `Removed ${names}.`
        : [
            open.length
              ? `${names}: still in use by ${needed.join(', ')}.`
              : `No open work needs ${names}.`,
            ...(files.length
              ? ['wl did not write these files in it:', ...files.map((file) => `  ${file}`)]
              : []),
            open.length
              ? 'Next: finish or drop that work before cleaning.'
              : 'Next: keep any file you want, then remove the rest with wl clean --old-folders.',
          ].join('\n'),
  )
  return EXIT.ok
}
