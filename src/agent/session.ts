// Each adapter recognises its own session variable. Ancestry breaks ties because an inner
// client can inherit the outer client's variable (#202).
import { ADAPTERS } from '../../adapters/index.js'
import { ancestorNames } from '../shared/ancestry.js'
import type { ClientSession } from '../state/events.js'

/**
 * Which client this command runs in and how that is known, or null outside of all of them. With
 * several and no way to tell, its client is null.
 */
export function resolveSession(env: NodeJS.ProcessEnv) {
  const candidates: ClientSession[] = []
  for (const adapter of Object.values(ADAPTERS)) {
    const id = adapter.session(env)
    if (id) candidates.push({ client: adapter.id, id })
  }
  const [first, second] = candidates
  if (!first) return null
  if (!second) return { ...first, reason: 'session variable', ignored: [] }
  for (const name of ancestorNames(env)) {
    const nearest = candidates.find(({ client }) => ADAPTERS[client]?.processNames.includes(name))
    if (nearest)
      return {
        ...nearest,
        reason: 'nearest client process',
        ignored: candidates.filter((candidate) => candidate !== nearest),
      }
  }
  return { client: null, id: null, reason: 'no matching client process', ignored: candidates }
}

/** The session of this command, or null when there is none or when it is not sure. */
export function detectSession(env: NodeJS.ProcessEnv): ClientSession | null {
  const found = resolveSession(env)
  return found?.client && found.id ? { client: found.client, id: found.id } : null
}

/** How the client of this session lets wl write where its own sandbox does not reach (#507). */
export function sandboxNote(env: NodeJS.ProcessEnv): string | undefined {
  const id = detectSession(env)?.client
  return id && Object.hasOwn(ADAPTERS, id) ? ADAPTERS[id]?.sandboxNote : undefined
}

/** Why a recorded session cannot be read here, or null. */
export function missingSessionAdapter(session: ClientSession | null): string | null {
  return session && !Object.hasOwn(ADAPTERS, session.client)
    ? `the session was recorded by ${session.client}, which this wl has no adapter for`
    : null
}
