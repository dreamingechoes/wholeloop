// Who can have made a decision, from the place where its command runs (#704). A client that wl does not
// know, a container and a script leave no session to read, so a missing session alone says nothing: only a
// terminal where the person can be asked, with no client among the programs that started it, is theirs.
import { ADAPTERS } from '../../adapters/index.js'
import { detectSession, resolveSession } from '../agent/session.js'
import { settingIn } from '../check/settings.js'
import { ancestorNames } from '../shared/ancestry.js'
import { CliError, EXIT } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import type { ClientSession } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig } from '../state/store.js'

export type Asked = Pick<Io, 'env' | 'confirm' | 'invented'>

export type Place =
  | { is: 'session'; session: ClientSession }
  | { is: 'terminal' }
  /** The commands of this program are never the person's, and there is no session to read. */
  | { is: 'client'; program: string }
  | { is: 'nowhere' }

/** The programs that the person named as clients, because wl does not know them. */
function namedPrograms(env: NodeJS.ProcessEnv): string[] {
  try {
    const value = settingIn(readUserConfig(storeRoot(env)), 'agent-programs')
    return !value || value === 'none' ? [] : String(value).split(',')
  } catch {
    // A file that cannot be read is reported by the command that needs it.
    return []
  }
}

/** The system keeps only the first characters of a name on Linux. */
const KEPT = 15
const same = (name: string, wanted: string) =>
  name === wanted || (name.length === KEPT && wanted.startsWith(name))

/** The client that started this command, wherever it is among the programs above it. */
function clientAbove(env: NodeJS.ProcessEnv): string | undefined {
  const known = Object.values(ADAPTERS).flatMap(({ processNames }) => processNames)
  const wanted = [...known, ...namedPrograms(env)]
  return [...ancestorNames(env)].find((name) => wanted.some((one) => same(name, one)))
}

/** Whether nobody but the person started this. It says nothing about somebody being there to answer. */
export const isOwnTerminal = (env: NodeJS.ProcessEnv): boolean =>
  !env[HEADLESS] && !resolveSession(env) && !clientAbove(env)

/**
 * Where this command runs. `nowhere` is not a permission: it means that nobody can say who asked
 * for it.
 */
export function whereFrom({ env, confirm, invented }: Asked): Place {
  if (invented) return { is: 'terminal' }
  const session = detectSession(env)
  if (session) return { is: 'session', session }
  const program = clientAbove(env) ?? (resolveSession(env) ? 'a client' : undefined)
  if (program) return { is: 'client', program }
  return confirm && !env[HEADLESS] ? { is: 'terminal' } : { is: 'nowhere' }
}

/** Whether the person can be asked here, which is what the decisions that open something need. */
export const inOwnTerminal = (io: Asked): boolean => whereFrom(io).is === 'terminal'

export const ASK_NEXT = 'run it in your own terminal, or answer in the session of your client.'

/** Why nothing that is decided here can be the person's. */
export const nobodyHere = (place: Extract<Place, { is: 'client' | 'nowhere' }>) =>
  place.is === 'client'
    ? `${place.program} started this command and wl cannot read its session`
    : 'Nobody could be asked here'

/** What wl doctor says about the place where it runs. */
export function whoseDecisions(place: Place): string {
  if (place.is === 'terminal') return 'yours, because this is your own terminal.'
  if (place.is === 'session')
    return `yours once you answer in this session of ${place.session.client}.`
  return `refused. ${nobodyHere(place)}. To decide, ${ASK_NEXT}`
}

/** Refuses what only the person decides, before anything is written. */
export function requirePlace(io: Asked, kept: string): void {
  const place = whereFrom(io)
  if (place.is === 'client' || place.is === 'nowhere')
    throw new CliError(`${nobodyHere(place)}, so ${kept}.`, EXIT.refused, ASK_NEXT)
}

/** Something that gives more is never taken from a command alone: the person sees it and says yes. */
export async function confirmed(io: Io, question: string, not: string): Promise<void> {
  if (io.invented || !inOwnTerminal(io)) return
  const answer = await io.confirm?.(`${question} [y/N] `)
  if (!/^y(?:es)?$/i.test(answer?.trim() ?? ''))
    throw new CliError(`${not}.`, EXIT.refused, 'run it again when you want it.')
}
