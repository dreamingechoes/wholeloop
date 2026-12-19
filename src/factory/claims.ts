// A closed draft frees an item only when the host confirms that it never merged.
import { gh } from '../shared/gh.js'
import type { RunState } from '../state/project.js'
import { appendEvent } from '../state/store.js'
import type { Task } from './queue.js'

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
    try {
      const view = JSON.parse(
        gh(root, env, ['pr', 'view', run.pr.url, '--json', 'state,mergedAt'], 15_000),
      )
      if (view.state === 'MERGED' || view.mergedAt) merged = true
      else if (view.state === 'CLOSED') {
        if (run.phase !== 'closed' && run.phase !== 'dropped')
          appendEvent(store, run.id, root, {
            type: 'pr.closed',
            url: run.pr.url,
            number: run.pr.number,
          })
      } else if (view.state !== 'OPEN' || run.phase !== 'dropped') taken = true
    } catch {
      taken = true
      notes.push(`Item ${item.id}: could not confirm the state of ${run.pr.url}.`)
    }
  }
  if (merged) notes.push(`Item ${item.id} already merged; queue a new item for another change.`)
  if (merged || taken) return []
  const superseded = new Set(history.flatMap((run) => run.requeuedFrom?.run ?? []))
  return [{ item, earlier: history.find((run) => !superseded.has(run.id)) }]
}
