// What a watch of the factory knows between one pass and the next. Each part of the watch reads and
// changes this one object, so none of them keeps a copy that the others do not see.

import type { GoalStop } from '../goal/intake.js'
import { activePolicy, ask, type Policy } from '../policy/policy.js'
import { type Clock, systemClock } from '../shared/clock.js'
import type { Io } from '../shared/io.js'
import { ownProcess } from '../shared/processes.js'
import { type FactoryState, readFactory, saveWatch } from '../state/factory.js'
import type { RunState } from '../state/run-state.js'
import { appendWatchEvent, newRunId } from '../state/store.js'
import type { Choice, chooseItems } from './choose.js'
import type { Factory, Share } from './pass.js'
import { openIntake, pausedNow } from './pause.js'
import { grantedBindings, type Queued } from './queue.js'
import type { Notice } from './tell.js'
import type { Candidate } from './work.js'

export const WATCH =
  'wl factory --watch [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>] [--json]'

/** Its state has a closed list of reasons, and a new wl is not in it: there, the message says it. */
export type Ending = { reason: NonNullable<FactoryState['reason']> | 'updated'; message: string }
/** A run to carry on, with the person's answer when it has one, or a queue item to take. */
export type Job =
  | { key: string; run: RunState; answer?: string; candidate?: undefined }
  | { key: string; run?: undefined; candidate: Candidate }
export interface Active {
  slug: string
  since: number
  reserved: Share
}

export interface WatchOptions {
  root: string
  store: string
  io: Io
  grant: Policy
  parallel: number
  interval: number
  options: { client?: string; model?: string; json?: boolean }
}

type Pause = ReturnType<typeof pausedNow>
type Silent = 'queue' | 'host'

export interface Watch extends WatchOptions {
  clock: Clock
  /** The interval in milliseconds. */
  every: number
  /** Undefined when the policy has routines, signals or goals alone. */
  pinned: Policy['queue']
  started: string
  id: string
  factory: Factory
  /** The policy of this moment with the bindings that it was granted with, or an error to ask for it. */
  authorized: () => { current: Policy } & ReturnType<typeof grantedBindings>
  intake: ReturnType<typeof openIntake>
  notes: string[]
  active: Map<string, Active>
  working: Set<Promise<void>>
  jobs: Job[]
  pass: number
  next: number
  waiting?: string
  announced?: string
  settled: boolean
  closing?: Ending
  pull: FactoryState['integrationPullRequest']
  integrated: number
  queue: Queued[]
  reading: Parameters<typeof chooseItems>[0]['reading']
  offered: Set<string>
  waits: Pick<Choice, 'left' | 'merges'>
  /** Each reason is told once, also by the watch that takes over from another. */
  told: Map<string, string>
  news: Choice['left']
  paused?: Pause
  announcedPause?: Pause
  empty?: boolean
  goalStops?: GoalStop[]
  hostNotices: Notice[]
  /** What did not answer, and when it is asked again. */
  silence: Record<Silent, { times: number; until: number }>
  /** What new work runs with, which is another client while the chosen one cannot work. */
  chosen: Factory['options']
}

const HOUR = 60 * 60_000

/** A moment as the records write it. */
export const iso = (at: number) => new Date(at).toISOString()

/**
 * A watch before its first pass. It keeps the queue that the grant named, and each pass refuses
 * another one.
 */
export function openWatch(input: WatchOptions): Watch {
  const { root, store, io, grant, interval, options } = input
  const clock = io.clock ?? systemClock
  const pinned = grantedBindings(grant, root, store).queue && grant.queue
  const before = readFactory(store, root)
  const paused = before?.watch?.paused ?? before?.paused
  const notes: string[] = []
  const authorized: Watch['authorized'] = () => {
    const current = activePolicy(store, root, clock.now())
    if (current.queue !== pinned)
      return ask(
        'The task bindings changed or were never granted. Review them and grant a policy again.',
      )
    return { current, ...grantedBindings(current, root, store) }
  }
  const factory: Factory = { root, store, io, usage: WATCH, options, notes, authorized }
  return {
    ...input,
    ...{ clock, every: interval * 60_000, pinned, factory, authorized, notes },
    started: iso(clock.now()),
    id: newRunId('watch'),
    intake: openIntake(factory),
    active: new Map(),
    working: new Set(),
    ...{ jobs: [], pass: 0, next: clock.now(), settled: false },
    pull: before?.integrationPullRequest,
    integrated: -1,
    queue: [],
    reading: { root, store, env: io.env, said: new Map() },
    offered: new Set(),
    waits: { left: [], merges: [] },
    told: new Map((before?.watch ?? before)?.left?.map(({ id, reason }) => [id, reason])),
    news: [],
    ...{ paused, announcedPause: paused, hostNotices: [] },
    silence: { queue: { times: 0, until: 0 }, host: { times: 0, until: 0 } },
    chosen: options,
  }
}

/** Write a line for whoever looks at the terminal. With `--json` it says nothing. */
export function say({ io, options, clock }: Watch, line: string) {
  if (!options.json) io.out(`${iso(clock.now()).slice(0, 16)}Z ${line}`)
}

/** Add an event to the log of the watch, which is not the one of a run. */
export const log = (
  { store, id, root, clock }: Watch,
  event: Parameters<typeof appendWatchEvent>[3],
) => appendWatchEvent(store, id, root, event, new Date(clock.now()))

/** Write how the watch is now, for the other commands to read. */
export function publish(watch: Watch, nextPass?: number) {
  const { store, root, started, interval, pass, waiting, paused, empty, notes, waits } = watch
  saveWatch(store, root, {
    started,
    ...ownProcess(),
    interval,
    pass,
    ...(nextPass ? { nextPass: iso(nextPass) } : {}),
    ...(waiting ? { waiting } : {}),
    ...(paused ? { paused } : {}),
    ...(empty ? { empty: true as const } : {}),
    active: [...watch.active.values()].map(({ slug }) => slug),
    ...(notes.length ? { notes: [...new Set(notes)] } : {}),
    ...(waits.left.length ? { left: waits.left } : {}),
    ...(waits.merges.length ? { merges: waits.merges } : {}),
  })
}

/** Change the cause of the pause, or end it. The same cause keeps the time when it began. */
export function pause(
  watch: Watch,
  found: Parameters<typeof pausedNow>[0] | undefined,
  now: number,
) {
  watch.paused = found && pausedNow(found, watch.paused, now)
}

/** Longer each time, so something that is down is not asked at every pass. */
export function unanswered({ silence, every }: Watch, what: Silent, now: number) {
  const { times } = silence[what]
  const until = now + Math.min(Math.max(HOUR, every), every * 2 ** times)
  silence[what] = { times: times + 1, until }
  return times ? iso(until) : undefined
}

/** Something answered again, so the wait before asking it goes back to nothing. */
export const answers = ({ silence }: Watch, what: Silent) => {
  silence[what] = { times: 0, until: 0 }
}

/** The runs that somebody is leading now. Whoever looks at the records leaves them alone. */
export const busySlugs = ({ active }: Watch) =>
  new Set([...active.values()].map(({ slug }) => slug))
