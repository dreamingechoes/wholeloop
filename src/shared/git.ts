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
