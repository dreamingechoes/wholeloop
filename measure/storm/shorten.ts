// The shortest storm that still fails in the same way, so that a person reads one task and not a hundred (#797).
import type { Queue, Storm } from './plan.js'
import type { Rule } from './rules.js'

/** Each storm with one thing less, the largest things first. */
function* less(storm: Storm): Generator<Storm> {
  const { queues } = storm
  if (queues.length > 1) for (const queue of queues) yield { ...storm, queues: [queue] }
  const change = function* (index: number, queue: Queue): Generator<Storm> {
    const put = (own: Queue): Storm => ({
      ...storm,
      queues: queues.map((other, at) => (at === index ? own : other)),
    })
    const { tasks, cut, policyEnds, ...rest } = queue
    const half = Math.ceil(tasks.length / 2)
    const without = (kept: Queue['tasks']) =>
      put({
        ...{ ...rest, cut, tasks: kept },
        ...(kept.some(({ id }) => id === policyEnds) ? { policyEnds } : {}),
      })
    if (tasks.length > 2) {
      yield without(tasks.slice(0, half))
      yield without(tasks.slice(half))
    }
    if (tasks.length > 1)
      for (const { id } of tasks) yield without(tasks.filter((task) => task.id !== id))
    if (policyEnds !== undefined) yield put({ ...rest, tasks, cut })
    if (cut.length) yield put({ ...queue, cut: [] })
    for (const { id, faults } of tasks)
      for (const fault of faults)
        yield put({
          ...queue,
          tasks: tasks.map((task) =>
            task.id === id ? { id, faults: faults.filter((one) => one !== fault) } : task,
          ),
        })
  }
  for (const [index, queue] of queues.entries()) yield* change(index, queue)
}

/**
 * Takes things out of a storm while it goes on breaking that rule. Every try runs again, so `tries` says how
 * many there can be: what it has by then is the answer.
 */
export async function shortest(
  storm: Storm,
  rule: Rule,
  fails: (storm: Storm) => Promise<readonly Rule[]>,
  tries = 40,
): Promise<Storm> {
  let found = storm
  let left = tries
  for (let smaller: Storm | undefined = storm; smaller; ) {
    smaller = undefined
    for (const one of less(found)) {
      if (left <= 0) return found
      left -= 1
      if (!(await fails(one)).includes(rule)) continue
      found = one
      smaller = one
      break
    }
  }
  return found
}
