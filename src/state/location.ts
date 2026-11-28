// Where the per-user store lives. Platform differences stay in this one function (#6).
import { join } from 'node:path'

export function storeRoot(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string {
  if (env.WHOLELOOP_HOME) return env.WHOLELOOP_HOME
  const home = env.HOME ?? env.USERPROFILE
  if (!home) throw new Error('Cannot find the home directory; set WHOLELOOP_HOME.')
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'wholeloop')
  return join(env.XDG_STATE_HOME || join(home, '.local', 'state'), 'wholeloop')
}
