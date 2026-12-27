// Where the files of each piece of work live. By default they stay out of the target repository, in
// a folder of the person's own for it (#460). The repository layout keeps them in .wholeloop/,
// which ignores itself through its own .gitignore, so no tracked file ever changes (#6).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { worktreesOn } from '../check/chosen.js'
import { type Config, readConfig, workspaceSetting } from '../check/config.js'
import { locationEnv, projectsRoot, realPath, storeRoot } from '../state/location.js'
import { readMoves, repositoryName } from '../state/repositories.js'

/** The work folder as a checkout names it: its own folder, or a build checkout's link. */
export const WORK_DIR = join('.wholeloop', 'work')
export const WORKTREES_DIR = join('.wholeloop', 'worktrees')

/** The person's folder for a repository. Its id tells apart two clones with the same name. */
export function projectDir(root: string): string {
  const env = locationEnv()
  const name = repositoryName(readMoves(storeRoot(env)), root)
  const label = basename(name.split('\0')[0] ?? '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .slice(0, 40)
  const id = createHash('sha256').update(name).digest('hex').slice(0, 10)
  return join(realPath(projectsRoot(env)), `${label || 'repository'}-${id}`)
}

/**
 * Whether new work of a repository stays inside it. A build without a checkout of its own runs in
 * the person's, where nothing could link to a folder elsewhere, so `worktrees` off keeps it too.
 */
export function keepsInRepository(root: string): boolean {
  if (workspaceSetting(root) === 'repository') return true
  let config: Config | null = null
  try {
    config = readConfig(root)
  } catch {
    // wl check reports a file that cannot be read.
  }
  return !worktreesOn(config)
}

const inRepository = (root: string) => join(root, WORK_DIR)
const inProject = (root: string) => join(projectDir(root), 'work')

/**
 * The folder that holds the work of a slug. Work ends where it started: the setting only decides
 * for a slug that has no folder yet, so changing it never loses a file.
 */
function holder(root: string, slug: string): string {
  const [repository, project] = [inRepository(root), inProject(root)]
  const [old, own] = [repository, project].map((folder) => existsSync(join(folder, slug)))
  if (old !== own) return old ? repository : project
  return keepsInRepository(root) ? repository : project
}

export const workFolder = (root: string, slug: string) => join(holder(root, slug), slug)

/** Creates the folder that holds a slug, and the slug's own inside it. */
export function openWorkFolder(root: string, slug: string): string {
  const parent = holder(root, slug)
  const folder = join(parent, slug)
  mkdirSync(folder, { recursive: true })
  if (parent === inRepository(root) && !existsSync(join(parent, '.gitignore')))
    writeFileSync(join(parent, '.gitignore'), '*\n')
  return folder
}

/** Every folder that can hold work of a repository, the one for new work first. */
export function workHolders(root: string): string[] {
  const folders = [inProject(root), inRepository(root)]
  return keepsInRepository(root) ? folders.reverse() : folders
}

export const specPath = (root: string, slug: string) => join(workFolder(root, slug), 'spec.md')

/** The spec as a build checkout reaches it, through its link to the work folder. */
export const linkedSpec = (checkout: string, slug: string) =>
  join(checkout, WORK_DIR, slug, 'spec.md')

/** An initiative's plan sits where a change's spec would, under its own name (#138). */
export const initiativePath = (root: string, slug: string) =>
  join(workFolder(root, slug), 'initiative.md')

/** A researched question's brief, in the folder of its own slug (#254). */
export const briefPath = (root: string, slug: string) => join(workFolder(root, slug), 'brief.md')

/** A framed problem's document, in the folder of its own slug (#242). */
export const problemPath = (root: string, slug: string) =>
  join(workFolder(root, slug), 'problem.md')

/** What a goal asks for, in the folder of its own slug (#604). */
export const goalPath = (root: string, slug: string) => join(workFolder(root, slug), 'goal.md')

/**
 * Where the checkout of a build lives, as the run records it: relative to the repository when it
 * is inside, absolute otherwise. It goes with the work folder, because the build needs both.
 */
export function worktreePath(root: string, slug: string, name = slug): string {
  return holder(root, slug) === inRepository(root)
    ? join(WORKTREES_DIR, name)
    : join(projectDir(root), 'worktrees', name)
}

/** The folders that can hold checkouts of a repository, as Git reports them. */
export const worktreeFolders = (root: string) => [
  join(root, WORKTREES_DIR),
  join(projectDir(root), 'worktrees'),
]

/** Whether a recorded checkout is one that wl opens for a slug, in either layout. */
export const ownsWorktree = (root: string, slug: string, recorded: string) =>
  worktreeFolders(root).some((folder) => join(folder, slug) === checkoutPath(root, recorded))

/** A recorded checkout as a path that can be opened, whichever layout recorded it. */
export const checkoutPath = (root: string, recorded: string) => resolve(root, recorded)

/** A path to print: short inside the current folder, and whole anywhere else. */
export function shownPath(cwd: string, path: string): string {
  const short = relative(cwd, path)
  return !short || short.startsWith('..') || isAbsolute(short) ? path : short
}
