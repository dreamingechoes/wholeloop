// A build's own checkout (#156, #157): a git worktree next to the work folder, so the person's
// checkout keeps its branch and its uncommitted changes while the build runs, and two builds can
// run at once. wl creates it; removing it is the person's, through a command wl release prints.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { worktreeLinks } from '../check/chosen.js'
import type { Config } from '../check/config.js'
import { onDisk } from '../shared/durable.js'
import { addWorktree, excludeFile, git } from '../shared/git.js'
import { checkoutPath, openWorkFolder, WORK_DIR, worktreePath } from '../workspace/paths.js'
import type { SetupResult } from './setup.js'

/**
 * Where to edit, as the step sees it. A headless turn already runs inside the worktree, and a path
 * relative to the repository root there led a client to resolve the spec against the person's
 * checkout, outside the directory it may read. Inside the worktree, the build is in "./".
 */
export function buildingIn(root: string, worktree: string, cwd: string): string {
  const real = (path: string) => (existsSync(path) ? realpathSync(path) : resolve(path))
  return real(cwd) === real(checkoutPath(root, worktree)) ? '.' : worktree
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
  /** Where the run keeps its checkout. A planning one stands next to the build's. */
  recorded = worktreePath(root, slug),
): string {
  const dir = checkoutPath(root, recorded)
  if (existsSync(dir)) return dir
  const parent = dirname(dir)
  mkdirSync(parent, { recursive: true })
  // Inside the repository the folder ignores itself, like the work folder, so the person's git
  // status never shows a build's checkout.
  if (!isAbsolute(recorded) && !existsSync(join(parent, '.gitignore')))
    writeFileSync(join(parent, '.gitignore'), '*\n')
  const target = branch
    ? base
      ? ['-b', branch, dir, base]
      : [dir, branch]
    : ['--detach', dir, base ?? 'HEAD']
  addWorktree(root, dir, target)
  linkWorkFolder(root, dir, dirname(openWorkFolder(root, slug)))
  return dir
}

/**
 * Criteria and kept checks name scripts as `.wholeloop/work/<slug>/...`, relative to where they
 * run, and the work folder is never committed. The worktree gets a link to the folder that holds
 * the work of its slug, kept out of every commit through the repository's own exclude file, which
 * git reads in every worktree. Copying it would leave two folders to drift apart.
 */
export function linkWorkFolder(root: string, dir: string, target: string): void {
  const link = join(dir, WORK_DIR)
  mkdirSync(dirname(link), { recursive: true })
  if (!existsSync(link)) {
    // A link that leads nowhere is left by a repository that moved (#463).
    rmSync(link, { force: true })
    symlinkSync(target, link, 'dir')
  }
  const exclude = excludeFile(root)
  const line = `/${WORK_DIR.split('\\').join('/')}`
  const current = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
  if (!current.split('\n').includes(line)) {
    mkdirSync(join(exclude, '..'), { recursive: true })
    appendFileSync(
      exclude,
      `${current && !current.endsWith('\n') ? '\n' : ''}# wholeloop: the work folder linked into build worktrees\n${line}\n`,
    )
    onDisk(exclude)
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
