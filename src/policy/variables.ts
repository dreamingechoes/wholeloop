// What the turns of a grant and their checks receive from the environment, as names that a person can read
// (#608). The grant keeps the names of the setting, so no change can add one for itself.
import { ADAPTERS } from '../../adapters/index.js'
import { readConfig } from '../check/config.js'
import { SETTINGS, settingIn } from '../check/settings.js'
import type { policyVariables } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import { turnVariables } from '../run/guard.js'
import type { Io } from '../shared/io.js'
import { andList } from '../shared/text.js'
import { CHECK_VARIABLES, leftOut, pick, withCheckNames } from '../shared/variables.js'
import { readUserConfig } from '../state/store.js'
import type { Policy } from './policy.js'

type Variables = Value<typeof policyVariables>
type Granted = Pick<Policy, 'variables'>

/** The names in `turn-env`: those of the repository, or else the person's. */
export function turnEnv(root: string | null, store: string): string[] {
  const layers = [...(root ? [readConfig(root)] : []), readUserConfig(store)]
  const value = layers.map((layer) => settingIn(layer, 'turn-env')).find((found) => found)
  const names = String(value ?? SETTINGS['turn-env'].default)
  return names === 'none' ? [] : names.split(',')
}

/** The names that are not in this environment. A star stands for whatever there is. */
export const absent = (names: readonly string[], env: NodeJS.ProcessEnv) =>
  names.filter((name) => !name.includes('*') && env[name] === undefined)

/** An environment that also says which variables the checks under this grant receive. */
export const underGrant = (io: Io, { variables }: Granted): Io => ({
  ...io,
  env: withCheckNames(io.env, variables),
})

/** What the checks under this grant do not receive. */
export const outside = (env: NodeJS.ProcessEnv, names: readonly string[]) =>
  leftOut(env, pick(env, names))

/** Which variables go to a turn and which stay out, by their names and never by their values. */
export function variablesOf(
  { variables }: Granted,
  env: NodeJS.ProcessEnv,
  clients: readonly string[],
): Variables {
  const names = variables ?? []
  const usual = pick(env, names)
  const turns = Object.assign(
    {},
    ...clients.flatMap((id) => {
      const adapter = ADAPTERS[id]
      return adapter ? [turnVariables(withCheckNames(env, names), adapter)] : []
    }),
  )
  const signIn = Object.keys(turns).filter((name) => !(name in usual) && name !== CHECK_VARIABLES)
  return {
    all: !variables,
    received: variables ? Object.keys(usual).sort() : [],
    signIn: variables ? signIn.sort() : [],
    credentials: variables ? leftOut(env, { ...usual, ...turns }).credentials : [],
    missing: absent(names, env),
  }
}

/**
 * Which variables go to a turn and which stay out, for the person, with how to add one that the
 * checks need.
 */
export function variableLines({ all, received, signIn, credentials, missing }: Variables) {
  if (all)
    return [
      'Variables: a turn and its checks receive every one, because this grant is from before the list. The next grant uses it.',
    ]
  return [
    `Variables of a turn and its checks: ${received.join(', ') || 'none'}.`,
    ...(signIn.length ? [`Only the client also receives ${andList(signIn)}.`] : []),
    ...(credentials.length
      ? [
          `They look like credentials and stay out: ${credentials.join(', ')}. If the checks need one, run wl config set turn-env <name> and grant again.`,
        ]
      : []),
    ...(missing.length ? [`Not set here: ${missing.join(', ')}, which turn-env names.`] : []),
  ]
}
