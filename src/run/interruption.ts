// Read from the records and the locks whether a controller died in the middle of a run. Status, the
// reports and the watch share this, and none of it changes anything.
import type { headlessInterruption, headlessStep } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import type { RunEvent } from '../state/events.js'
import { projectRun } from '../state/project.js'
import type { RunState } from '../state/run-state.js'
import { readRun, repositoryLock } from '../state/store.js'

type Interruption = Value<typeof headlessInterruption>
export type Of<T extends RunEvent['type']> = Extract<RunEvent, { type: T }>
type Shown = Pick<RunState, 'id' | 'repo' | 'headless'> & { phase: string }

const ENDED = ['dropped', 'closed', 'released', 'learned', 'done']

/** The events that show each step finished. */
export const DELIVERED: Record<Value<typeof headlessStep>, readonly string[]> = {
  plan: ['plan.approved'],
  build: ['build.committed', 'build.kept'],
  'pull request': ['pr.opened', 'pr.updated', 'pr.ready'],
}

/** The event that shows a review finished. */
export const REVIEWED: readonly string[] = ['headless.reviewed']
/** The event that shows that a model wrote the reserved checks (#684). */
export const WRITTEN: readonly string[] = ['reserved.written']

/** The last event of a type, or undefined. */
export const latest = <T extends RunEvent['type']>(events: readonly RunEvent[], type: T) =>
  events
    .slice()
    .reverse()
    .find((event): event is Of<T> => event.type === type)

/** Where the last controller's work begins, or -1 when it recorded how it ended. */
export function openAttempt(events: readonly RunEvent[]): number {
  const types = events.map(({ type }) => type)
  const start = types.lastIndexOf('headless.started')
  return start >
    Math.max(types.lastIndexOf('headless.stopped'), types.lastIndexOf('factory.stopped'))
    ? start
    : -1
}

/** What reading a run shows when no controller is working on it any more. */
export function interruptionOf(
  store: string,
  run: Pick<RunState, 'id' | 'repo'>,
): { interrupted?: Interruption; lock?: string } | null {
  if (openAttempt(readRun(store, run.id)) < 0) return null
  const lock = repositoryLock(store, run.repo, run.id)
  if (lock?.state === 'held') return null
  if (lock?.state === 'unknown') return { lock: lock.path }
  // The controller may have finished between the two reads, so the record is read again.
  const events = readRun(store, run.id)
  const start = events[openAttempt(events)]
  if (!start) return null
  const { interrupted, current } = projectRun(events)?.headless ?? {}
  return { interrupted: interrupted ?? current ?? { at: start.at } }
}

/** What was cut and how it goes on. */
export const interruptionLine = ({ at, step, review, reserves }: Interruption, slug: string) =>
  `${reserves ? 'reserved checks' : review ? 'review' : (step ?? 'run')} interrupted at ${at}, which wl run ${slug} or the next watch continues`

/** Add what only the locks know to a run that is about to be shown. */
export function withInterruption<T extends Shown>(store: string, run: T): T {
  const seen =
    run.headless && !run.headless.stop && !ENDED.includes(run.phase) && interruptionOf(store, run)
  return seen && run.headless ? { ...run, headless: { ...run.headless, ...seen } } : run
}

/**
 * The person's words that a dead controller was using, unless their step was finished. The caller
 * checks them against the stop they answered, exactly as when they were given.
 */
export function answerInUse(events: readonly RunEvent[]) {
  if (openAttempt(events) < 0) return null
  const stop = events.map(({ type }) => type).lastIndexOf('headless.stopped')
  const since = events.slice(stop + 1)
  if (stop < 0 || since.some(({ type }) => Object.values(DELIVERED).flat().includes(type)))
    return null
  const reply = latest(since, 'headless.replied')
  const resumed = latest(since, 'factory.resumed')
  const recorded = events.find(
    (event) => event.type === 'factory.answered' && event.id === resumed?.answer,
  )
  const text = reply?.text ?? (recorded?.type === 'factory.answered' ? recorded.text : undefined)
  const asked = projectRun(events.slice(0, stop + 1))
  return text && asked ? { text, asked, answer: resumed?.answer } : null
}
