// Finds what a client recorded in an environment of its own (#609). Its home is a folder of the store, one
// for each run, so a turn can go on with the conversation of the one before and its cost can be read.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import type { AdapterContext, ClientAdapter, SessionEntry } from '../install/adapter.js'
import { skillFiles } from '../install/skills.js'
import { storeRoot } from '../state/location.js'

const folder = (store: string) => join(store, 'turns')

/** The home of the client in that environment, one for each run. */
export const homeOf = (store: string, id: string) =>
  join(folder(store), 'homes', id.replace(/[^\w-]/g, '_'))

/**
 * The one folder with the calls of every turn. It stays when a turn ends, and `leftOf` finds in it
 * what each turn left.
 */
export const callsFolder = (store: string) => join(folder(store), 'calls')
/**
 * The folders that turns of this work left. Each has a name that is never used again, because a virtual
 * machine can keep seeing the one that was there before.
 */
export const leftOf = (store: string, id: string): string[] =>
  existsSync(callsFolder(store))
    ? readdirSync(callsFolder(store)).filter((name) => name.startsWith(`${id}~`))
    : []
const placeOf = (store: string, client: string, session: string) =>
  join(folder(store), 'sessions', `${client}-${session.replace(/[^\w-]/g, '_')}`)

/**
 * The home folder of the turns of an environment, with the skills of now. The turn before could
 * write there, so nothing that it left is followed, and wl writes no file through a link.
 */
export function openHome(
  store: string,
  id: string,
  adapter: ClientAdapter,
  place: Pick<AdapterContext, 'root' | 'cwd'>,
): AdapterContext {
  mkdirSync(homeOf(store, id), { recursive: true, mode: 0o700 })
  const home = realpathSync(homeOf(store, id))
  const context = contextIn(home, place)
  const skills = relative(home, adapter.skillsDir('user', context))
  clear(home, skills)
  const files = {
    ...Object.fromEntries(
      Object.entries(skillFiles()).map(([file, text]) => [join(skills, file), text]),
    ),
    ...adapter.environment.homeFiles,
  }
  for (const [file, text] of Object.entries(files)) {
    clear(home, file)
    mkdirSync(dirname(join(home, file)), { recursive: true, mode: 0o700 })
    writeFileSync(join(home, file), text)
  }
  return context
}

/** Removes this path, or the first part of it that is not a folder. */
function clear(home: string, path: string) {
  let at = home
  for (const part of dirname(path)
    .split(sep)
    .filter((part) => part !== '.')) {
    at = join(at, part)
    const found = lstatSync(at, { throwIfNoEntry: false })
    if (!found) return
    if (!found.isDirectory()) return rmSync(at, { force: true })
  }
  rmSync(join(home, path), { recursive: true, force: true })
}

/** Remember in which home a conversation is. The first answer stays. */
export function keepSession(store: string, client: string, session: string, home: string) {
  const place = placeOf(store, client, session)
  if (existsSync(place)) return
  mkdirSync(dirname(place), { recursive: true, mode: 0o700 })
  writeFileSync(place, home)
}

/** Where the client wrote in that environment: its usual folders, in a home of its own. */
const contextIn = (
  home: string,
  { root, cwd }: Pick<AdapterContext, 'root' | 'cwd'>,
): AdapterContext => ({ home, env: { HOME: home }, root, ...(cwd ? { cwd } : {}), elsewhere: true })

/** The context with which the records of this session can be read. */
export function sessionContext(
  client: string,
  session: string | undefined,
  context: AdapterContext,
): AdapterContext {
  if (!session) return context
  const place = placeOf(storeRoot({ HOME: context.home, ...context.env }), client, session)
  return existsSync(place) ? contextIn(readFileSync(place, 'utf8'), context) : context
}

/** The entries of a session, wherever its client ran. */
export const sessionEntries = (
  client: string,
  session: string,
  context: AdapterContext,
): SessionEntry[] | null =>
  ADAPTERS[client]?.readSession?.(session, sessionContext(client, session, context)) ?? null
