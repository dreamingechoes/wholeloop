// Opens a file in the browser that the person already uses, and says when it did not (#601).
import { spawn } from 'node:child_process'
import { HEADLESS } from './headless.js'

/** How long a program may take to fail. One that goes on is the browser itself, which stays open. */
const SETTLES_MS = 3000

/** Why nothing would be seen, or null when there is a person in front of a screen. */
export function noScreen(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string | null {
  if (env[HEADLESS]) return 'nobody watches this turn'
  if (env.SSH_CONNECTION || env.SSH_TTY) return 'this session is remote'
  if (platform !== 'darwin' && !env.DISPLAY && !env.WAYLAND_DISPLAY) return 'there is no screen'
  return null
}

/** Null when it opened, and otherwise why it did not. */
export function openInBrowser(
  file: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  settles = SETTLES_MS,
): Promise<string | null> {
  const none = noScreen(env, platform)
  if (none) return Promise.resolve(none)
  const program = platform === 'darwin' ? 'open' : 'xdg-open'
  return new Promise((resolve) => {
    // Its own group and no pipes, so the browser outlives this command and never writes over it.
    const child = spawn(program, [file], { env, detached: true, stdio: 'ignore' })
    const timer = setTimeout(() => {
      child.unref()
      resolve(null)
    }, settles)
    const end = (problem: string | null) => {
      clearTimeout(timer)
      resolve(problem)
    }
    child.once('error', () => end(`${program} is not available`))
    child.once('exit', (code) => end(code === 0 ? null : `${program} failed`))
  })
}
