// The turns of its client sessions that worked on a rollout or on a checkpoint (#701). Both wait for
// days, and the same sessions do other work meanwhile, so the time between two events says nothing.
import type { SessionEntry } from '../install/adapter.js'
import type { StepKind } from './kinds.js'
import { SKILL, type Step } from './steps.js'

/** One session as it was read. No id is one that was found by time, for events that name none. */
export interface SessionRead {
  id: string | null
  entries: readonly SessionEntry[]
}
type Moment = { at: number; session: string | null }
interface Turn extends Pick<SessionRead, 'id'> {
  from: number
  to: number
  entries: readonly SessionEntry[]
}

const time = ({ at }: { at: string }) => Date.parse(at)
/** A build has turns that only edit files, so its sessions are read from its start to its end. */
export const waits = (kind: StepKind) => kind === 'rollout' || kind === 'learn'

/** From each message of the person to the next one. Two sessions at once each have their own. */
function turnsOf({ id, entries }: SessionRead): Turn[] {
  const sorted = [...entries].sort((a, b) => time(a) - time(b))
  const starts = sorted.flatMap((entry, index) => (entry.role === 'person' ? [index] : []))
  if (starts[0] !== 0) starts.unshift(0)
  return starts.map((start, index) => {
    const next = sorted[starts[index + 1] ?? sorted.length]
    return {
      ...{ id, entries: sorted.slice(start, starts[index + 1]) },
      from: index ? time(sorted[start] as SessionEntry) : Number.NEGATIVE_INFINITY,
      to: next ? time(next) : Number.POSITIVE_INFINITY,
    }
  })
}

const within = ({ id, from, to }: Turn, { at, session }: Moment) =>
  id === session && at >= from && at < to

const joined = (turns: readonly Turn[]) =>
  turns.flatMap(({ entries }) => entries).sort((a, b) => time(a) - time(b))

interface OwnTurns {
  entries: SessionEntry[]
  /** What the other turns hold, without those of another run: each step of it, in its session. */
  rest(others: readonly { session: string | null; first: number; last: number }[]): SessionEntry[]
  /** Whether something was recorded in one of these turns, and not in another session meanwhile. */
  holds(moment: Moment): boolean
}

/**
 * The turns where one of the given steps recorded something, or that started with the skill of one.
 */
export function ownTurns(steps: readonly Step[], sessions: readonly SessionRead[]): OwnTurns {
  const moments = steps.flatMap(({ events }) =>
    events.map((event) => ({ at: time(event), session: event.session?.id ?? null })),
  )
  const skills = steps.map(({ kind }) => SKILL[kind])
  const turns = sessions.flatMap(turnsOf)
  const own = turns.filter((turn) => {
    const { role, skill } = turn.entries[0] ?? {}
    return (
      moments.some((moment) => within(turn, moment)) ||
      (role === 'person' && skill !== undefined && skills.includes(skill))
    )
  })
  return {
    entries: joined(own),
    rest: (others) =>
      joined(
        turns.filter(
          (turn) =>
            !own.includes(turn) &&
            !others.some(
              ({ session, first, last }) =>
                session === turn.id && turn.from <= last && turn.to > first,
            ),
        ),
      ),
    holds: (moment) => own.some((turn) => within(turn, moment)),
  }
}
