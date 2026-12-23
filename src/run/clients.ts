// Read the choice of client and model from the settings, and refuse to start work that a later step
// could not finish because its client is missing.
import { ADAPTERS, DEFAULT_ADAPTER } from '../../adapters/index.js'
import { clientModules } from '../../adapters/registry.js'
import { readConfig } from '../check/config.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import { detectSession } from '../cli/session.js'
import type { ClientAdapter } from '../install/adapter.js'
import { findOnPath } from '../shared/path-command.js'
import { readUserConfig } from '../state/store.js'
import {
  type Choice,
  type Given,
  type ModelStep,
  resolveChoices,
  reviewOn,
  verifyResearchOn,
} from './choice.js'

/** The client for a step that no command or setting names one for. */
export function fallbackClient(env: NodeJS.ProcessEnv) {
  const session = detectSession(env)?.client
  return session
    ? { client: session, from: 'the client you are in' }
    : { client: DEFAULT_ADAPTER.id, from: 'the default client' }
}

export function currentChoices(
  root: string | null,
  store: string,
  env: NodeJS.ProcessEnv,
  given?: Given,
) {
  return resolveChoices({
    given,
    repository: root ? readConfig(root) : null,
    user: readUserConfig(store),
    fallback: fallbackClient(env),
  })
}

export const reviewsOn = (root: string | null, store: string) =>
  reviewOn(root ? readConfig(root) : null, readUserConfig(store))

export const checksResearch = (root: string | null, store: string) =>
  verifyResearchOn(root ? readConfig(root) : null, readUserConfig(store))

export function clientAdapter(client: string, usage: string): ClientAdapter {
  const failure = clientModules().find((module) => module.id === client && !module.loaded)
  if (failure)
    throw new CliError(
      `The client module ${client} failed: ${failure.findings
        .filter(({ ok }) => !ok)
        .map(({ name }) => name)
        .join(', ')}.`,
      EXIT.refused,
      `run wl doctor ${client} to inspect the module.`,
    )
  const adapter = Object.hasOwn(ADAPTERS, client) ? ADAPTERS[client] : undefined
  if (!adapter) throw usageError(`Name a client: ${Object.keys(ADAPTERS).join(', ')}.`, usage)
  return adapter
}

/** Whether a model exists is only known by its client, so this can only look for the client. */
export function requireClients(
  steps: readonly ModelStep[],
  choices: Partial<Record<ModelStep, Choice>>,
  env: NodeJS.ProcessEnv,
  usage: string,
) {
  for (const step of steps) {
    const client = choices[step]?.client
    if (!client) continue
    clientAdapter(client, usage)
    if (!findOnPath(client, env))
      throw new CliError(
        `The ${step}${step === 'review' ? ' of the build' : ' step'} needs ${client}, which is not on your PATH.`,
        EXIT.refused,
        `install it, or choose another client with --client or wl config set ${step}-client <id>.`,
      )
  }
}
