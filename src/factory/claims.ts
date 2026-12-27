// A closed draft frees an item only when the host confirms that it never merged.
import { hostFor } from '../hosts/index.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import type { Task } from './queue.js'

type RequestState = 'merged' | 'closed' | 'open' | 'other' | 'unknown' | 'none'
export interface HostReading {
  root: string
  store: string
  env: NodeJS.ProcessEnv
  /** What the host already said in this pass, so it is asked once for each pull request. */
  said: Map<string, RequestState>
  /** Only reads, so a close that it sees is not recorded. */
  only?: boolean
}

function ask(run: RunState, { root, store, env, only }: HostReading): RequestState {
  if (!run.pr) return 'none'
  try {
    const view = hostFor(root, env, run.pr.url).view(run.pr.url, ['state', 'mergedAt'], 15_000)
    if (view.state === 'MERGED' || view.mergedAt) return 'merged'
    if (view.state !== 'CLOSED') return view.state === 'OPEN' ? 'open' : 'other'
    if (!only && run.phase !== 'closed' && run.phase !== 'dropped')
      appendEvent(store, run.id, root, {
        type: 'pr.closed',
        url: run.pr.url,
        number: run.pr.number,
      })
    return 'closed'
  } catch {
    return 'unknown'
  }
}

/** What the host says of a run's request. A close is recorded, because it frees the item. */
export function requestState(run: RunState, reading: HostReading): RequestState {
  const state = reading.said.get(run.id) ?? ask(run, reading)
  reading.said.set(run.id, state)
  return state
}

/** Whether a run is the work of this task, by its id or by its address. */
export const isFor = (item: Pick<Task, 'id' | 'url'>, { tracker }: RunState) =>
  tracker?.id === item.id || Boolean(item.url && tracker?.url === item.url)

/** Whether an item can be taken, what already works on it and which run it would follow. */
export function claimOf(
  item: Task,
  attached: readonly RunState[],
  reading: HostReading,
  notes: string[],
): { state: 'free' | 'taken' | 'merged'; run?: RunState; earlier?: RunState } {
  const history = attached.filter((run) => isFor(item, run))
  let taken: RunState | undefined
  let merged: RunState | undefined
  for (const run of history) {
    if (run.merge || run.integrated || run.policyMerge?.commit) {
      merged = run
      continue
    }
    if (!run.pr) {
      if (run.phase !== 'dropped') taken ??= run
      continue
    }
    const state = requestState(run, reading)
    if (state === 'merged') merged = run
    else if (state === 'unknown') {
      taken ??= run
      notes.push(`Item ${item.id}: could not confirm the state of ${run.pr.url}.`)
    } else if (state !== 'closed' && (state !== 'open' || run.phase !== 'dropped')) taken ??= run
  }
  if (merged) notes.push(`Item ${item.id} already merged; queue a new item for another change.`)
  if (merged) return { state: 'merged', run: merged }
  if (taken) return { state: 'taken', run: taken }
  const superseded = new Set(history.flatMap((run) => run.requeuedFrom?.run ?? []))
  return { state: 'free', earlier: history.find((run) => !superseded.has(run.id)) }
}

/** Whether the work of a run is an item of the tracker. A proposal of a routine and a signal without
 * a task have a text of their own, and nobody can comment on it or move its card. */
export const onTracker = (
  run: RunState,
): run is RunState & { tracker: NonNullable<RunState['tracker']> } =>
  Boolean(run.tracker && !run.maintenance && (!run.signal || run.signal.task))
