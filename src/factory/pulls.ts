// The factory answers for the pull requests that it opened (#510). Each pass reads what the code
// host says of them, once. It never waits for a check: the next pass reads it again.
import { loadRun } from '../build/context.js'
import { hostProblem } from '../hosts/answer.js'
import { type Policy, policyForRun } from '../policy/policy.js'
import { readPrStatus } from '../pr/status.js'
import { pullRequestNext } from '../run/facts.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent, readRun } from '../state/store.js'
import { openRuns, standing } from './escalation.js'
import { cause, type Factory } from './pass.js'

/** Published as it was committed, and open when the host was last asked. */
const published = (run: RunState) =>
  run.phase === 'in review' &&
  run.pr?.head === run.commit &&
  (!run.prObservation ||
    run.prObservation.url !== run.pr?.url ||
    run.prObservation.state === 'OPEN')

/** A controller already worked from this answer of the host and stopped. */
function tried(events: readonly RunEvent[]) {
  // What it waited for is not in the answer of the host, so it is tried again.
  const stop = events.filter((event) => event.type === 'headless.stopped').at(-1)
  if (stop?.type === 'headless.stopped' && stop.stop.waiting) return false
  const last = (type: RunEvent['type']) => events.map((event) => event.type).lastIndexOf(type)
  return last('headless.started') > last('pr.observed')
}

export interface Pulls {
  /** Runs to carry on, oldest first. */
  due: RunState[]
  /** Runs that were left waiting for the person. */
  parked: RunState[]
  /** The runs that the host answered for, so what is recorded of them is from now. */
  read: Set<string>
  /** The host gave no answer, so nothing more was asked of it. */
  silent?: true
}

/**
 * Read each open pull request once, and say which ones need work and which ones wait. When the host
 * does not answer it stops asking, and says `silent`.
 */
export function lookAtPulls(
  { root, store, io, usage, notes }: Pick<Factory, 'root' | 'store' | 'io' | 'usage' | 'notes'>,
  grant: Policy,
  busy: ReadonlySet<string> = new Set(),
): Pulls {
  const found: Pulls = { due: [], parked: [], read: new Set() }
  for (const seen of openRuns(store, root).filter(published).reverse()) {
    if (busy.has(seen.slug)) continue
    const before = standing(seen, readRun(store, seen.id))
    if (before.running || before.answer) continue
    try {
      readPrStatus(loadRun(io, seen.slug, usage), io)
      found.read.add(seen.id)
      const context = loadRun(io, seen.slug, usage)
      const { run } = context
      // Nobody records the end of an attempt, and its goal has to know it to go on (#606).
      if (run.goalOf && run.pr && run.prObservation?.state === 'CLOSED') {
        const { url, number } = run.pr
        appendEvent(store, run.id, root, { type: 'pr.closed', url, number })
      }
      if (run.prObservation?.state !== 'OPEN') continue
      const now = io.clock?.now() ?? Date.now()
      const next = pullRequestNext(context, policyForRun(grant, run), io.env, now)
      if (next === 'follow-up' || next === 'ready') {
        if (!tried(readRun(store, run.id))) found.due.push(run)
      } else if (next && next.message !== before.stop?.message) {
        appendEvent(store, run.id, root, { type: 'factory.stopped', stop: next })
        found.parked.push(run)
      }
    } catch (error) {
      // One pull request that cannot be read must not keep the others, or the queue, from going on.
      notes.push(`${seen.slug}: ${cause(error)} The next pass tries again.`)
      if (hostProblem(cause(error))) {
        found.silent = true
        break
      }
    }
  }
  return found
}
