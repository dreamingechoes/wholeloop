// The GitHub CLI, run through execFile with explicit arguments, as wl pr and wl release use it.
// The person's own gh sign-in is the only credential; wl never stores or asks for a token.
import { execFileSync } from 'node:child_process'
import { CliError, EXIT } from '../cli/errors.js'

export function gh(cwd: string, env: NodeJS.ProcessEnv, args: string[], timeout?: number): string {
  return execFileSync('gh', args, {
    cwd,
    env,
    timeout,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

export function requireGh(cwd: string, env: NodeJS.ProcessEnv): void {
  try {
    gh(cwd, env, ['auth', 'status'])
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    throw new CliError(
      missing ? 'The GitHub CLI (gh) is not installed.' : 'gh is not signed in.',
      EXIT.refused,
      missing
        ? 'ask the person to install gh from https://cli.github.com and run gh auth login.'
        : 'ask the person to run gh auth login.',
    )
  }
}
