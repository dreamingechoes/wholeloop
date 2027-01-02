// What must be true at the end of a storm, whatever failed (#797). It is judged by what the services received
// and by what is left on the computer. Of the records of wl it only asks that they can be read and that they say an end.
import type { Change, StormTask } from './plan.js'

/** One change that the code host made, as it wrote it down at that moment. */
export interface Received {
  what: Change
  task: number
  /** The policy went on and the task was still asked for, as the service knew it then. */
  allowed: boolean
}

export interface TaskEnd {
  id: number
  faults: Readonly<StormTask['faults']>
  /** Where its work ended, or nothing when it goes on. */
  end: 'merged' | 'ready' | 'draft' | 'stopped' | 'not taken' | null
  reason?: string
  /** What its turns used, with what the policy says that they can use, and by how much they can pass it. */
  used: { tokens: number; limit: number; past: number }
}

export interface Evidence {
  tasks: readonly TaskEnd[]
  received: readonly Received[]
  /** The processes and the locks that stayed once nothing was at work. */
  left: readonly string[]
  /** The records that cannot be read, or that have a line that cannot. */
  unread: readonly string[]
}

const RULES = [
  'one end',
  'done once',
  'allowed',
  'within limits',
  'nothing left',
  'readable',
] as const
export type Rule = (typeof RULES)[number]
export interface Broken {
  rule: Rule
  task?: number
  detail: string
}

/** Every rule that did not hold, in the order of the rules. Nothing when the storm passed. */
export function broken({ tasks, received, left, unread }: Evidence): Broken[] {
  const found: Broken[] = []
  const say = (rule: Rule, detail: string, task?: number) =>
    found.push({ rule, detail, ...(task === undefined ? {} : { task }) })
  for (const { id, end, reason } of tasks) {
    if (!end) say('one end', 'its work goes on, and nothing works on it', id)
    else if ((end === 'stopped' || end === 'not taken') && !reason?.trim())
      say('one end', `it is ${end} without a reason`, id)
  }
  const times = new Map<string, number>()
  for (const { what, task } of received) {
    const key = `${what} ${task}`
    times.set(key, (times.get(key) ?? 0) + 1)
  }
  for (const [key, count] of times) {
    const [what, task] = key.split(' ')
    if (count > 1) say('done once', `${what} was done ${count} times`, Number(task))
  }
  for (const { what, task, allowed } of received)
    if (!allowed) say('allowed', `${what} was done when nothing allowed it any more`, task)
  for (const { id, used } of tasks)
    if (used.tokens > used.limit + used.past)
      say(
        'within limits',
        `it used ${used.tokens} output tokens, its limit is ${used.limit}, and it can be passed by ${used.past}`,
        id,
      )
  for (const one of left) say('nothing left', one)
  for (const one of unread) say('readable', one)
  return found.sort((a, b) => RULES.indexOf(a.rule) - RULES.indexOf(b.rule))
}
