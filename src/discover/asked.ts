// Whether each place was asked, from the records of the client and not from the word of the agent
// (#511). Where no record can be read, nobody can tell, and the brief says so.
import { homedir } from 'node:os'
import { ADAPTERS } from '../../adapters/index.js'
import { detectSession } from '../cli/session.js'
import { STEP } from '../cost/kinds.js'
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'
import type { RunEvent } from '../state/events.js'
import type { Asked, Place } from './places.js'

/** One tool has another spelling in each client: server.tool, server__tool or server_tool. */
const key = (tool: string) => tool.toLowerCase().replace(/[^a-z0-9]+/g, '_')
const serverOf = (tool: string) => key(tool.split('.')[0] ?? '')

const contextOf = (env: NodeJS.ProcessEnv, root: string): AdapterContext => ({
  env,
  home: env.HOME || homedir(),
  root,
})

/** Why this client cannot reach the tool of a place, or null when it can or nobody knows. */
export function unreachable(place: Place, env: NodeJS.ProcessEnv, root: string): string | null {
  const session = detectSession(env)
  if (place.channel !== 'tool' || !place.source || !session) return null
  const context = contextOf(env, root)
  const has = (adapter: ClientAdapter | undefined) =>
    adapter?.mcpServers?.(context).some((name) => key(name) === serverOf(place.source ?? ''))
  const here = has(ADAPTERS[session.client])
  if (here !== false) return null
  return Object.values(ADAPTERS).some((adapter) => adapter.id !== session.client && has(adapter))
    ? `${place.source} is configured for another one`
    : `${place.source} is not in its settings`
}

/** Whether one turn of wl asked its place, from the record that its own client keeps. */
export function askedInTurn(
  { name, channel, source = '' }: Place,
  { client, session, since }: { client: string; session: string | undefined; since: number },
  /** What the commands of the turn said, for a place that is one. */
  answers: readonly boolean[],
  env: NodeJS.ProcessEnv,
  root: string,
): Asked {
  if (channel === 'command')
    return answers.length ? (answers.includes(true) ? 'answered' : 'failed') : 'never'
  // A file and its lines are checked where they are cited.
  if (name === 'repository') return 'answered'
  const used = session && ADAPTERS[client]?.toolsUsed?.(session, since, contextOf(env, root))
  if (!used) return 'unknown'
  const wanted = channel === 'tool' ? key(source) : 'web'
  const own = used.calls.filter(({ tool }) => key(tool) === wanted)
  if (own.length) return own.some(({ failed }) => !failed) ? 'answered' : 'failed'
  return channel === 'tool' && used.hidden.map(key).includes(serverOf(source)) ? 'unknown' : 'never'
}

export interface Records {
  asked: Map<string, Asked>
  /** Tools that were used and that no source of the question names. */
  outside: string[]
  /** False when some place could not be checked. */
  checked: boolean
}

export function readRecords(
  places: readonly Place[],
  events: readonly RunEvent[],
  env: NodeJS.ProcessEnv,
  root: string,
): Records {
  const since = Date.parse(events.find(({ type }) => type === 'discover.started')?.at ?? '')
  const context = contextOf(env, root)
  const current = detectSession(env)
  const sessions = new Map(
    [
      // A turn that wl started asks for itself, and not for the session.
      ...events.flatMap(({ session, type }) =>
        session && STEP[type] !== 'apart' ? [session] : [],
      ),
      ...(current ? [current] : []),
    ]
      .filter(({ client }) => client)
      .map((session) => [`${session.client} ${session.id}`, session]),
  )
  const records = [...sessions.values()].map(({ client, id }) => {
    const adapter = ADAPTERS[client]
    return {
      used: adapter?.toolsUsed?.(id, since, context) ?? null,
      heard:
        adapter
          ?.readSession?.(id, context)
          ?.filter(
            ({ at, role, answer }) => Date.parse(at) > since && (role === 'person' || answer),
          ).length ?? null,
    }
  })
  const readable = records.length > 0 && records.every(({ used }) => used)
  const calls = records.flatMap(({ used }) => used?.calls ?? [])
  const hidden = new Set(records.flatMap(({ used }) => used?.hidden ?? []).map(key))

  const askedOf = ({ name, channel, source = '' }: Place): Asked => {
    if (channel === 'command') {
      const asks = events.flatMap((event) =>
        event.type === 'discover.asked' && event.source === name ? [event.answered] : [],
      )
      return asks.length ? (asks.includes(true) ? 'answered' : 'failed') : 'never'
    }
    if (channel === 'person') {
      if (records.some(({ heard }) => heard)) return 'answered'
      return records.length && records.every(({ heard }) => heard !== null) ? 'never' : 'unknown'
    }
    const own = calls.filter(({ tool }) => key(tool) === key(source))
    if (own.length) return own.some(({ failed }) => !failed) ? 'answered' : 'failed'
    return readable && !hidden.has(serverOf(source)) ? 'never' : 'unknown'
  }
  const bound = places.filter(({ channel }) => channel)
  const asked = new Map(bound.map((place) => [place.name, askedOf(place)]))
  // A page can also be read without the client's own tools, so nothing says that it was not.
  if (calls.some(({ tool, failed }) => tool === 'web' && !failed)) asked.set('web', 'answered')
  const listed = new Set(
    places.flatMap(({ name, channel, source }) =>
      channel === 'tool' && source ? [key(source)] : [key(name)],
    ),
  )
  return {
    asked,
    outside: [...new Set(calls.map(({ tool }) => tool))].filter((tool) => !listed.has(key(tool))),
    checked: readable && !hidden.size,
  }
}
