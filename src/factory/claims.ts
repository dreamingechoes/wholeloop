// A closed draft frees an item only when the host confirms that it never merged.
import { hostFor } from '../hosts/index.js'
import type { RunState } from '../state/project.js'
import { appendEvent } from '../state/store.js'
import type { Task } from './queue.js'

/** What the host says of a run's request. A close is recorded, because it frees the item. */
export function requestState(
  run: RunState,
  { root, store }: { root: string; store: string },
  env: NodeJS.ProcessEnv,
): 'merged' | 'closed' | 'open' | 'other' | 'unknown' | 'none' {
  if (!run.pr) return 'none'
  try {
    const view = hostFor(root, env, run.pr.url).view(run.pr.url, ['state', 'mergedAt'], 15_000)
    if (view.state === 'MERGED' || view.mergedAt) return 'merged'
    if (view.state !== 'CLOSED') return view.state === 'OPEN' ? 'open' : 'other'
    if (run.phase !== 'closed' && run.phase !== 'dropped')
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

export function availableItem(
  item: Task,
  attached: RunState[],
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  notes: string[],
): { item: Task; earlier?: RunState }[] {
  const history = attached.filter(
    ({ tracker }) => tracker?.id === item.id || tracker?.url === item.url,
  )
  let taken = false
  let merged = false
  for (const run of history) {
    if (run.merge || run.integrated) {
      merged = true
      continue
    }
    if (!run.pr) {
      taken ||= run.phase !== 'dropped'
      continue
    }
    const state = requestState(run, { root, store }, env)
    if (state === 'merged') merged = true
    else if (state === 'unknown') {
      taken = true
      notes.push(`Item ${item.id}: could not confirm the state of ${run.pr.url}.`)
    } else if (state !== 'closed' && (state !== 'open' || run.phase !== 'dropped')) taken = true
  }
  if (merged) notes.push(`Item ${item.id} already merged; queue a new item for another change.`)
  if (merged || taken) return []
  const superseded = new Set(history.flatMap((run) => run.requeuedFrom?.run ?? []))
  return [{ item, earlier: history.find((run) => !superseded.has(run.id)) }]
}
