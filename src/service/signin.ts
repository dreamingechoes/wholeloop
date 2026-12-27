// Whether the clients that the factory needs have an account to work with, as each one says it. No
// turn starts, and only the answer is kept: what a client prints can name the person's account.

import { agentEnvironment } from '../agent/environment.js'
import type { SignIn } from '../install/adapter.js'
import { clientAdapter } from '../run/clients.js'
import { turnVariables } from '../run/guard.js'
import { findOnPath } from '../shared/path-command.js'
import { runCommand } from '../shared/process.js'
import { shellWord } from '../shared/shell.js'
import { leftOut, pick } from '../shared/variables.js'

const LIMIT_MS = 20_000

export interface ClientSignIn {
  client: string
  state: SignIn | 'not found'
}

/** Whether one client is signed in. A client that does not say it is `unknown`. */
export async function signInOf(
  client: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<ClientSignIn> {
  const environment = agentEnvironment(cwd, env)
  if (environment) {
    // It has no sign-in but the variables that go in, and only a turn can say whether they work.
    const { environment: own } = clientAdapter(client, 'wl factory service check')
    const { credentials } = leftOut(pick(env, own.signInVariables ?? []), pick(env, []))
    return { client, state: credentials.length ? 'signed in' : 'unknown' }
  }
  if (!findOnPath(client, env)) return { client, state: 'not found' }
  const adapter = clientAdapter(client, 'wl factory service check')
  const { signIn } = adapter.headless
  if (!signIn) return { client, state: 'unknown' }
  const { output, timedOut } = await runCommand([client, ...signIn.args].map(shellWord).join(' '), {
    cwd,
    // What its turns receive, so an account that they would not have does not count.
    env: turnVariables(env, adapter),
    timeoutMs: LIMIT_MS,
  })
  return { client, state: timedOut ? 'unknown' : signIn.read(output) }
}

/** Whether a client is signed in, in words. */
export function signInLine({ client, state }: ClientSignIn): string {
  if (state === 'signed in') return `${client} is signed in.`
  if (state === 'signed out') return `${client} has no sign-in there, so its turns would not work.`
  return state === 'not found'
    ? `${client} is not on the PATH there, so its turns would not work.`
    : `${client} does not say whether it is signed in.`
}
