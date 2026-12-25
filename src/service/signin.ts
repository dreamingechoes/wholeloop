// Whether the clients that the factory needs have an account to work with, as each one says it. No
// turn starts, and only the answer is kept: what a client prints can name the person's account.
import type { SignIn } from '../install/adapter.js'
import { clientAdapter } from '../run/clients.js'
import { findOnPath } from '../shared/path-command.js'
import { runCommand } from '../shared/process.js'
import { shellWord } from '../shared/shell.js'

const LIMIT_MS = 20_000

export interface ClientSignIn {
  client: string
  state: SignIn | 'not found'
}

export async function signInOf(
  client: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<ClientSignIn> {
  if (!findOnPath(client, env)) return { client, state: 'not found' }
  const { signIn } = clientAdapter(client, 'wl factory service check').headless
  if (!signIn) return { client, state: 'unknown' }
  const { output, timedOut } = await runCommand([client, ...signIn.args].map(shellWord).join(' '), {
    cwd,
    env,
    timeoutMs: LIMIT_MS,
  })
  return { client, state: timedOut ? 'unknown' : signIn.read(output) }
}

export function signInLine({ client, state }: ClientSignIn): string {
  if (state === 'signed in') return `${client} is signed in.`
  if (state === 'signed out') return `${client} has no sign-in there, so its turns would not work.`
  return state === 'not found'
    ? `${client} is not on the PATH there, so its turns would not work.`
    : `${client} does not say whether it is signed in.`
}
