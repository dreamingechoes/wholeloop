// The tasks that wl made, after it made them: a last look at the ones that had not appeared, and what the
// person hears of the ones that are not as they were asked (#690).
import { cardNames } from '../factory/move.js'
import type { Notice } from '../factory/tell.js'
import type { Policy } from '../policy/policy.js'
import { changeRecord, recordedTasks } from '../signals/sources.js'
import { listRuns } from '../state/runs.js'
import { countsFrom, lastSeen, record } from './record.js'
import { seeCard, seeTask, taskAt } from './task.js'
import { type Action, differences, seenLine } from './words.js'

interface Place {
  root: string
  store: string
}
/** These have a stop of their own, which says the same. */
const OWN_STOP: readonly Action[] = ['flag', 'draft', 'ready']
const NEXT = 'Look at it there. What depends on it goes on after wl factory start.'

const wrongSignals = (place: Place, since: string) =>
  recordedTasks(place).filter(({ seen, at }) => seen?.result === 'different' && at > since)

/** What ended in another way. Each one has its own key, so the person hears of it once. */
export function differentNotices(root: string, store: string): Notice[] {
  const since = countsFrom(store, root)
  const runs = listRuns(store, { repo: root })
  return [
    ...differences(runs)
      .filter(({ seen }) => !OWN_STOP.includes(seen.action) && seen.at > since)
      .map(({ run, slug, seen }) => ({
        key: `seen ${run} ${seen.action} ${seen.at}`,
        text: `${slug}: ${seenLine(seen)}`,
        next: NEXT,
      })),
    ...wrongSignals({ root, store }, since).flatMap(({ source, id, mark, seen }) =>
      seen
        ? [
            {
              key: `seen ${mark}`,
              text: `Signal ${id} of ${source}: ${seenLine(seen)}`,
              next: NEXT,
            },
          ]
        : [],
    ),
  ]
}

/** The addresses of tasks that are not as wl made them, so nobody works on them by themselves. */
export function wrongTasks(root: string, store: string): ReadonlySet<string> {
  const since = countsFrom(store, root)
  return new Set([
    ...listRuns(store, { repo: root }).flatMap(({ nextTask, seen = [] }) =>
      nextTask?.url &&
      seen.some(
        ({ action, result, at }) => action === 'task' && result === 'different' && at > since,
      )
        ? [nextTask.url]
        : [],
    ),
    ...wrongSignals({ root, store }, since).flatMap(({ url }) => url ?? []),
  ])
}

/** Looks once more at each task that had not appeared. It goes before a pass makes any other. */
export async function settleTasks(
  place: Place & { io: { env: NodeJS.ProcessEnv }; notes: string[] },
  grant: Policy,
): Promise<void> {
  const { root, store, io, notes } = place
  const reader = { root, store, env: io.env, grant }
  const card = cardNames(root, store).queued
  try {
    for (const run of listRuns(store, { repo: root })) {
      const { url, title, note, at } = run.nextTask ?? {}
      // One without any result was made by a wl that ended before it could look.
      const last = lastSeen(run, 'task')?.result ?? (at && at >= grant.grantedAt && 'not known')
      if (url && title && last === 'not known')
        record(
          { root, store, run: run.id },
          await seeTask(reader, { url, title, card: note ? undefined : card }, true),
        )
    }
    for (const { source, mark, url, seen, title, at } of recordedTasks(place)) {
      const last = seen?.result ?? (at >= grant.grantedAt && 'not known')
      if (!url || last !== 'not known') continue
      const found =
        seen?.action === 'card'
          ? await seeCard(reader, taskAt(reader, url), seen.asked, true)
          : await seeTask(reader, { url, title }, true)
      await changeRecord(place, source, (known) => ({
        ...known,
        tasks: known.tasks.map((task) => (task.mark === mark ? { ...task, seen: found } : task)),
      }))
    }
  } catch {
    // Looking at a task never stops the work.
    notes.push('The tasks that wl made could not be looked at. The next pass tries again.')
  }
}
