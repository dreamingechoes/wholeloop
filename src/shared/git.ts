// Git queries and commands, always through execFile with explicit arguments so paths and messages
// are never interpreted by a shell.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import {
  knownBranch,
  knownCheckout,
  knownCommit,
  knownDefaultBranch,
  knownMerge,
  knownOrigin,
  knownTree,
} from './checkout.js'
import { onDisk } from './durable.js'
import { program } from './program.js'

/**
 * The arguments of a Git command, whose commits, trees and branches wait for the disk. Git leaves them in the
 * memory of the system by itself, and after a power cut a record could name a commit that is not there, or an
 * empty branch could stop every command of the repository (#798). Only a command that writes waits.
 */
export const kept = (...args: string[]): string[] => [
  ...['-c', 'core.fsync=committed,reference', '-c', 'core.fsyncMethod=batch'],
  ...args,
]

/**
 * Run Git and give what it printed, without the last line break. It throws when Git fails, so a
 * caller that expects a failure has to catch it. The arguments never go through a shell.
 */
export function git(cwd: string, args: string[]): string {
  return execFileSync(program('git'), kept(...args), {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    // Node.js stops at one megabyte, which the names of the files of a big project already pass.
    maxBuffer: 256 * 1024 * 1024,
  }).trim()
}

/**
 * The files a commit changed against its first parent, or null when the commit is not here. For a
 * merge commit that is what the merge brought in (#141).
 */
export function changedFiles(root: string, commit: string): string[] | null {
  try {
    return git(root, ['diff', '--name-only', `${commit}^`, commit])
      .split('\n')
      .filter(Boolean)
  } catch {
    return null
  }
}

/** The root of the checkout containing cwd, or null outside a git working tree. */
export function repoRoot(cwd: string): string | null {
  const known = knownCheckout(cwd)
  if (known) return known.checkout
  try {
    return git(cwd, ['rev-parse', '--show-toplevel'])
  } catch {
    return null
  }
}

/**
 * The root of a checkout and the one of its main worktree, where work is recorded. One Git process
 * gives both in the ordinary case.
 */
export function repositoryRoots(cwd: string): { checkout: string; main: string } | null {
  const known = knownCheckout(cwd)
  if (known) return { checkout: known.checkout, main: known.main }
  const roots = (checkout: string, common: string) => ({
    checkout,
    main: basename(common) === '.git' && dirname(common) !== checkout ? dirname(common) : checkout,
  })
  try {
    const lines = git(cwd, [
      'rev-parse',
      '--path-format=absolute',
      '--show-toplevel',
      '--git-common-dir',
    ]).split('\n')
    if (lines.length === 2 && lines[0] && lines[1]) return roots(lines[0].trim(), lines[1].trim())
  } catch {
    // Older Git or an unusual path may need the separate queries below.
  }
  // Newlines inside a path make the combined result ambiguous. Preserve the individual reads
  // and the fallback to the current checkout if Git cannot read its common directory.
  const top = repoRoot(cwd)
  if (!top) return null
  try {
    return roots(top, git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']))
  } catch {
    return { checkout: top, main: top }
  }
}

/**
 * Wait until the disk has the place of a new worktree in its repository. Git writes those files without waiting,
 * whatever its settings say, and after a power cut an empty one stops the commands of every worktree.
 */
export function worktreeOnDisk(dir: string): void {
  const place = readFileSync(join(dir, '.git'), 'utf8')
    .replace(/^gitdir: /, '')
    .trim()
  for (const name of ['HEAD', 'commondir', 'gitdir', 'index'])
    if (existsSync(join(place, name))) onDisk(join(place, name))
  for (const path of [place, dirname(place), join(dir, '.git'), dir]) onDisk(path)
}

/** Create a worktree in this folder, which is still one of its repository after a power cut. */
export function addWorktree(root: string, dir: string, args: string[]): void {
  git(root, ['worktree', 'add', '--quiet', ...args])
  worktreeOnDisk(dir)
}

/** The checkout's index, which a linked worktree keeps apart from the main one. */
export function indexFile(root: string): string {
  const known = knownCheckout(root)
  return known?.checkout === root
    ? join(known.directory, 'index')
    : resolve(root, git(root, ['rev-parse', '--git-path', 'index']))
}

/** The paths Git ignores here without a committed file. Every worktree shares it. */
export function excludeFile(root: string): string {
  const known = knownCheckout(root)
  return known?.checkout === root
    ? join(known.common, 'info', 'exclude')
    : resolve(root, git(root, ['rev-parse', '--git-path', 'info/exclude']))
}

/** The object a revision names, or null when there is none. A full ref is the cheapest to ask. */
export function revision(root: string, name: string): string | null {
  const commit = /^([0-9a-f]+)\^\{tree\}$/.exec(name)?.[1]
  const known = commit ? knownTree(root, commit) : knownCommit(root, name)
  if (known !== undefined) return known
  try {
    return git(root, ['rev-parse', '--verify', '--quiet', name])
  } catch {
    return null
  }
}

/** The commit checked out here. Git explains the failure when there is none. */
export const headCommit = (root: string): string =>
  knownCommit(root, 'HEAD') ?? git(root, ['rev-parse', 'HEAD'])

/** The tree of a commit that is here, such as the one just made. Git explains the failure. */
export const treeOf = (root: string, commit: string): string =>
  knownTree(root, commit) ?? git(root, ['rev-parse', `${commit}^{tree}`])

/** The commit being merged into this checkout, or null when no merge is in progress. */
export function mergeHead(root: string): string | null {
  const known = knownMerge(root)
  if (known !== undefined) return known
  try {
    return git(root, ['rev-parse', '--quiet', '--verify', 'MERGE_HEAD'])
  } catch {
    return null
  }
}

/** The commit of a base, which is a branch unless the person named something else. */
export const baseCommit = (root: string, base: string): string =>
  knownCommit(root, `refs/heads/${base}`) ?? git(root, ['rev-parse', base])

/** The main checkout, including when invoked from a linked worktree (#157). */
export function mainRoot(cwd: string): string | null {
  return repositoryRoots(cwd)?.main ?? null
}

/** Git's registered worktrees. NUL separators keep spaces and newlines in paths intact. */
export function gitWorktrees(root: string): { path: string; branch: string | null }[] {
  try {
    return git(root, ['worktree', 'list', '--porcelain', '-z'])
      .split('\0\0')
      .flatMap((record) => {
        const fields = record.split('\0')
        const path = fields[0]?.match(/^worktree (.+)$/s)?.[1]
        const branch = fields.find((field) => field.startsWith('branch refs/heads/'))
        return path ? [{ path, branch: branch?.slice('branch refs/heads/'.length) ?? null }] : []
      })
  } catch {
    return []
  }
}

/** Origin's address as configured, before any rewrite; empty when there is none. */
export function configuredOrigin(root: string): string {
  const known = knownOrigin(root)
  if (known !== undefined) return known ?? ''
  try {
    return git(root, ['config', '--get', 'remote.origin.url'])
  } catch {
    return ''
  }
}

/**
 * Whether the repository has a remote with the name `origin`. It does not say that it can be
 * reached.
 */
export function hasOrigin(root: string): boolean {
  return Boolean(knownOrigin(root) || remoteUrl(root))
}

/**
 * The address of `origin`, or null when there is none. It can hold a token, so it is not printed as
 * it is.
 */
export function remoteUrl(root: string): string | null {
  if (knownOrigin(root) === null) return null
  try {
    return git(root, ['remote', 'get-url', 'origin']) || null
  } catch {
    return null
  }
}

/**
 * The branch of a checkout, also one without commits. Null when a commit is checked out and not a
 * branch.
 */
export function currentBranch(root: string): string | null {
  const known = knownBranch(root)
  if (known) return known
  try {
    return git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  } catch {
    return null
  }
}

/** The branch work starts from: origin's default if known, otherwise main or master. */
export function defaultBranch(root: string): string {
  const known = knownDefaultBranch(root)
  if (known) return known
  try {
    return git(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']).replace(
      /^origin\//,
      '',
    )
  } catch {
    return (
      ['main', 'master'].find((name) => branchExists(root, name)) ?? currentBranch(root) ?? 'main'
    )
  }
}

/** Whether origin has the branch, as far as the last fetch knows; no network is touched. */
export const remoteBranchExists = (root: string, branch: string): boolean =>
  revision(root, `refs/remotes/origin/${branch}`) !== null

/**
 * Fetches one branch from origin so a comparison is current (#99). It never prompts for
 * credentials and gives up after a while, because a build or a release should not hang on the
 * network; the caller decides what a failure means. A branch origin does not have is not an error
 * worth reporting, so it is told apart.
 */
export function fetchBranch(
  root: string,
  branch: string,
): { ok: true } | { ok: false; missing: boolean; detail: string } {
  if (!hasOrigin(root)) return { ok: false, missing: true, detail: 'there is no origin' }
  try {
    execFileSync(program('git'), kept('fetch', '--quiet', 'origin', branch), {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: 20_000,
    })
    return { ok: true }
  } catch (error) {
    const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
    return {
      ok: false,
      missing: /couldn't find remote ref/i.test(detail),
      detail: detail.split('\n').at(-1) || 'git fetch failed',
    }
  }
}

/** Whether a commit has another one in its history. */
export function contains(root: string, base: string, tip: string): boolean {
  try {
    git(root, ['merge-base', '--is-ancestor', base, tip])
    return true
  } catch {
    return false
  }
}

/** How many commits origin's copy of the branch has that the local one lacks, or null if unknown. */
export function commitsBehind(root: string, branch: string): number | null {
  const local = `refs/heads/${branch}`
  const remote = `refs/remotes/origin/${branch}`
  // Both at one commit is the ordinary case, and needs no count.
  const [here, there] = [knownCommit(root, local), knownCommit(root, remote)]
  if (here && here === there) return 0
  // Without one of them, Git has nothing to count.
  if (here === null || there === null) return null
  try {
    return Number(git(root, ['rev-list', '--count', `${local}..${remote}`]))
  } catch {
    return null
  }
}

/** Whether origin has the branch right now, asking it rather than the last fetch; null if unknown. */
export function remoteHasBranch(root: string, branch: string): boolean | null {
  if (!hasOrigin(root)) return null
  try {
    execFileSync(program('git'), ['ls-remote', '--exit-code', '--heads', 'origin', branch], {
      cwd: root,
      stdio: 'ignore',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: 20_000,
    })
    return true
  } catch (error) {
    // ls-remote exits 2 when it reached origin and found no such branch.
    return (error as { status?: number }).status === 2 ? false : null
  }
}

/**
 * The commits a local branch has beyond a commit, as "sha subject" lines, newest first; null when
 * the branch does not exist here.
 */
export function commitsBeyond(
  root: string,
  branch: string,
  commits: readonly string[],
): string[] | null {
  if (!branchExists(root, branch)) return null
  const log = git(root, [
    'log',
    '--format=%h %s',
    `refs/heads/${branch}`,
    '--not',
    ...commits,
    '--',
  ])
  return log ? log.split('\n') : []
}

/**
 * Whether there is a local branch with this name. One that is only on the remote does not count.
 */
export const branchExists = (root: string, branch: string): boolean =>
  revision(root, `refs/heads/${branch}`) !== null

/** The name git would use for a new branch, or null when the name is not valid. */
export function validBranchName(root: string, name: string): string | null {
  // Words joined by hyphens and slashes, as the default pattern makes them, are always valid.
  if (/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/.test(name)) return name
  try {
    return git(root, ['check-ref-format', '--branch', name])
  } catch {
    return null
  }
}

/** Paths with uncommitted changes, including every untracked file that is not ignored. */
export function uncommittedPaths(root: string): string[] {
  // Not through git(): trimming would eat the leading space of " M <path>", a modified tracked
  // file, and shift its path by one character.
  const entries = execFileSync(
    program('git'),
    ['status', '--porcelain', '-z', '--untracked-files=all'],
    {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  ).split('\0')
  const paths: string[] = []
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index] ?? ''
    if (!entry) continue
    paths.push(entry.slice(3))
    // A rename or copy is followed by its original path, which is not a change of its own.
    if (entry[0] === 'R' || entry[0] === 'C') index++
  }
  return paths
}

/** Uncommitted changes, including untracked files that are not ignored. */
export function isClean(root: string): boolean {
  return git(root, ['status', '--porcelain']) === ''
}
