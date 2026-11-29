// Git queries and commands, always through execFile with explicit arguments so paths and messages
// are never interpreted by a shell.
import { execFileSync } from 'node:child_process'

export function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

/** The repository root containing cwd, or null outside a git working tree. */
export function repoRoot(cwd: string): string | null {
  try {
    return git(cwd, ['rev-parse', '--show-toplevel'])
  } catch {
    return null
  }
}

export function remoteUrl(root: string): string | null {
  try {
    return git(root, ['remote', 'get-url', 'origin']) || null
  } catch {
    return null
  }
}

export function currentBranch(root: string): string | null {
  try {
    return git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  } catch {
    return null
  }
}

/** The branch work starts from: origin's default if known, otherwise main or master. */
export function defaultBranch(root: string): string {
  try {
    return git(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']).replace(
      /^origin\//,
      '',
    )
  } catch {
    for (const name of ['main', 'master']) {
      try {
        git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`])
        return name
      } catch {
        // Try the next conventional name.
      }
    }
    return currentBranch(root) ?? 'main'
  }
}

export function branchExists(root: string, branch: string): boolean {
  try {
    git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
    return true
  } catch {
    return false
  }
}

/** Uncommitted changes, including untracked files that are not ignored. */
export function isClean(root: string): boolean {
  return git(root, ['status', '--porcelain']) === ''
}
