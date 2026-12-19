// A build's own checkout (#156, #157): a git worktree inside the repository, so the person's
// checkout keeps its branch and its uncommitted changes while the build runs, and two builds can
// run at once. wl creates it; removing it is the person's, through a command wl release prints.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { type Config, worktreeLinks } from '../check/config.js'
import { git } from '../shared/git.js'
import type { SetupResult } from './setup.js'

export const WORKTREES_DIR = join('.wholeloop', 'worktrees')
const WORK_LINK = join('.wholeloop', 'work')

/** Where a build's worktree lives, relative to the repository root. */
export const worktreePath = (slug: string) => join(WORKTREES_DIR, slug)

/**
 * Where to edit, as the step sees it. A headless turn already runs inside the worktree, and a path
 * relative to the repository root there led a client to resolve the spec against the person's
 * checkout, outside the directory it may read. Inside the worktree, the build is in "./".
 */
export function buildingIn(root: string, worktree: string, cwd: string): string {
  const real = (path: string) => (existsSync(path) ? realpathSync(path) : resolve(path))
  return real(cwd) === real(join(root, worktree)) ? '.' : worktree
}

/**
 * The worktree for a build, created when missing: on a new branch from `base`, or on the existing
 * branch when a follow-up comes back after the worktree was removed. Returns its absolute path.
 */
export function openWorktree(
  root: string,
  slug: string,
  branch: string | null,
  base: string | null,
): string {
  const dir = join(root, worktreePath(slug))
  if (existsSync(dir)) return dir
  // Like the work folder, the worktrees folder ignores itself, so the person's git status never
  // shows a build's checkout.
  const parent = join(root, WORKTREES_DIR)
  mkdirSync(parent, { recursive: true })
  if (!existsSync(join(parent, '.gitignore'))) writeFileSync(join(parent, '.gitignore'), '*\n')
  const target = branch
    ? base
      ? ['-b', branch, dir, base]
      : [dir, branch]
    : ['--detach', dir, base ?? 'HEAD']
  git(root, ['worktree', 'add', '--quiet', ...target])
  linkWorkFolder(root, dir)
  return dir
}

/**
 * Criteria and kept checks name scripts as `.wholeloop/work/<slug>/...`, relative to where they
 * run, and the work folder is never committed. The worktree gets a link to the person's work
 * folder, kept out of every commit through the repository's own exclude file, which git reads in
 * every worktree. Copying it would leave two folders to drift apart.
 */
function linkWorkFolder(root: string, dir: string): void {
  const target = join(root, WORK_LINK)
  mkdirSync(target, { recursive: true })
  mkdirSync(join(dir, '.wholeloop'), { recursive: true })
  if (!existsSync(join(dir, WORK_LINK))) symlinkSync(target, join(dir, WORK_LINK), 'dir')
  const exclude = resolve(root, git(root, ['rev-parse', '--git-path', 'info/exclude']))
  const line = `/${WORK_LINK.split('\\').join('/')}`
  const current = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
  if (!current.split('\n').includes(line)) {
    mkdirSync(join(exclude, '..'), { recursive: true })
    appendFileSync(
      exclude,
      `${current && !current.endsWith('\n') ? '\n' : ''}# wholeloop: the work folder linked into build worktrees\n${line}\n`,
    )
  }
}

export interface Prepared {
  setup: SetupResult | null
  linked: string[]
  /** Listed paths left out, each with the reason. */
  skipped: string[]
}

/** Link only ignored files so secrets stay in one place and never enter a commit. */
export function prepareWorktreeLinks(root: string, dir: string, config: Config | null) {
  const linked: string[] = []
  const skipped: string[] = []
  for (const path of worktreeLinks(config)) {
    if (!existsSync(join(root, path))) skipped.push(`${path} (not in your checkout)`)
    // A path git does not ignore would be committed with the build.
    else if (!ignored(root, path)) skipped.push(`${path} (git does not ignore it)`)
    else if (existsSync(join(dir, path))) skipped.push(`${path} (already there)`)
    else {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      symlinkSync(join(root, path), join(dir, path))
      linked.push(path)
    }
  }
  return { linked, skipped }
}

function ignored(root: string, path: string): boolean {
  try {
    git(root, ['check-ignore', '--quiet', path])
    return true
  } catch {
    return false
  }
}
