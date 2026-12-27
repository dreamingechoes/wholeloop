// How many corrections of a source a policy lets the factory start, and which ones are next. The
// recorded runs are counted each time, so a restart, a lane or a new grant cannot add more (#552).
import type { Value } from '../contracts/schema.js'
import type { signalUse } from '../contracts/signals.js'
import { requestState } from '../factory/claims.js'
import type { Policy } from '../policy/policy.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { decide } from './rules.js'
import {
  type Place,
  readingOf,
  recordOf,
  type Source,
  sourceStanding,
  sourcesOf,
} from './sources.js'

type Granted = NonNullable<Policy['signals']>[number]
type Use = Value<typeof signalUse>
const WEEK = 7 * 86_400_000
const OVER = ['dropped', 'closed', 'released', 'learned', 'done']

/** Whether a policy lets the factory start work that is in no queue. */
export const startsOwnWork = ({
  maintain,
  signals,
  goals,
}: Pick<Policy, 'maintain' | 'signals' | 'goals'>) =>
  Boolean(maintain?.length || goals?.length || signals?.some(({ limit }) => limit))

const runsOf = ({ root, store }: Place, name: string) =>
  listRuns(store, { repo: root }).filter(({ signal }) => signal?.source === name)

/** The corrections that somebody still has to finish or review. One without a proof has no draft. */
const unfinished = (place: Place, name: string): RunState[] => {
  const fixed = new Set(recordOf(place, name)?.fixes.map(({ run }) => run))
  return runsOf(place, name).filter(
    ({ id, merge, phase, unreproduced }) =>
      !merge && !unreproduced && !fixed.has(id) && !OVER.includes(phase),
  )
}

/**
 * How much of a granted source is used. When its command or its rules changed it stops, because the
 * person did not see those.
 */
export function signalUseOf(
  place: Place,
  { source, command, limit = 0 }: Granted,
  now: number,
): Use {
  const bound = sourcesOf(place).find(
    ({ name, channel }) => name === source && channel === 'command',
  )
  return {
    source,
    limit,
    started: runsOf(place, source).filter(({ signal }) =>
      Boolean(signal?.policy && Date.parse(signal.at) > now - WEEK),
    ).length,
    waiting: unfinished(place, source).length,
    ...(!bound
      ? { stopped: 'It is no longer bound to a command.' }
      : bound.fingerprint !== command
        ? {
            stopped:
              'Its command or its rules changed after the grant. Review them and grant a policy again.',
          }
        : {}),
  }
}

const roomIn = ({ limit, started, waiting, stopped }: Use) =>
  stopped ? 0 : Math.max(0, limit - Math.max(started, waiting))

/**
 * How much of a granted source is used, after the host said which drafts were already merged or
 * closed, if that matters.
 */
export function placesIn(place: Place, granted: Granted, env: NodeJS.ProcessEnv, now: number) {
  const use = signalUseOf(place, granted, now)
  if (roomIn(use) || use.stopped || use.started >= use.limit) return roomIn(use)
  const reading = { ...place, env, said: new Map() }
  const open = unfinished(place, use.source).filter(
    (run) => !['merged', 'closed'].includes(requestState(run, reading)),
  )
  return roomIn({ ...use, waiting: open.length })
}

/** How much of a granted source is used, in one sentence. */
export const signalUseLine = (
  { source, limit, started, waiting, stopped }: Use,
  minutes: string | number | boolean,
): string => {
  const reads = `Signals of ${source}: the factory reads them every ${minutes} minutes`
  if (stopped) return `Signals of ${source}: ${stopped} Until then the factory does not read them.`
  return limit
    ? `${reads} and starts at most ${limit} in seven days, and ${limit} without your review. It started ${started}, and ${waiting} ${waiting === 1 ? 'waits' : 'wait'}.`
    : `${reads} and starts none.`
}

/** One that somebody can start: it deserves it, and nothing was tried since it last changed. */
const startable = (place: Place, source: Source, env: NodeJS.ProcessEnv, now: number) =>
  sourceStanding(readingOf(place, env), source, now).deserve.filter(
    ({ slug, ended }) => !slug && !ended,
  )

interface SignalWork {
  source: string
  id: string
  title: string
  /** A rule of the person calls it urgent. */
  urgent: boolean
}

/** What the factory may start now from the last reading of each granted source. */
export function signalWork(
  place: Place,
  { signals = [] }: Pick<Policy, 'signals'>,
  env: NodeJS.ProcessEnv,
  now: number,
): SignalWork[] {
  if (!signals.some(({ limit }) => limit)) return []
  const sources = sourcesOf(place)
  return signals.flatMap((granted): SignalWork[] => {
    const source = sources.find(({ name }) => name === granted.source)
    if (!granted.limit || !source) return []
    const wanted = startable(place, source, env, now)
    if (!wanted.length) return []
    const room = placesIn(place, granted, env, now)
    const { urgent } = source.rules
    const items = recordOf(place, source.name)?.items ?? []
    return wanted
      .map(({ id, title }) => {
        const item = items.find((entry) => entry.id === id)
        return {
          source: source.name,
          id,
          title,
          urgent: Boolean(urgent && item && decide(urgent, item)),
        }
      })
      .sort((a, b) => Number(b.urgent) - Number(a.urgent))
      .slice(0, room)
  })
}
