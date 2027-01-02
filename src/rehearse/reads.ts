// The commands of the person in a trial (#688). The ones that only read run once and only after a yes.
// The ones that change something never run: they are shown as they would be written.
import type { rehearsedRead } from '../contracts/rehearsal.js'
import type { Value } from '../contracts/schema.js'
import { parseQueue } from '../factory/queue.js'
import { readItem } from '../factory/task-now.js'
import { resolveBindings } from '../integrations/bindings.js'
import { commandValue } from '../integrations/tool-value.js'
import type { Policy } from '../policy/policy.js'
import { flagChange, percentOf } from '../rollout/exposure.js'
import { runCommand } from '../shared/process.js'

export type Read = Value<typeof rehearsedRead>
interface Place {
  root: string
  store: string
  /** What the policy would give them. */
  env: NodeJS.ProcessEnv
}
interface Command {
  point: string
  command: string
  /** Where its number is in what it prints. */
  value?: string | undefined
}

const LONGEST_MS = 60_000
const DAY = 24 * 60 * 60_000

/** The bound commands of a grant that only read, in the order in which a trial runs them. */
export function readingCommands(
  { root, store }: Pick<Place, 'root' | 'store'>,
  policy: Policy,
): Command[] {
  const bound = resolveBindings(root, store).filter(({ channel }) => channel === 'command')
  const wanted = (point: string) =>
    (point === 'tasks.queue' && policy.queue) ||
    (point === 'tasks.item' && policy.task) ||
    policy.expose?.flags.some(({ flag }) => flag === point) ||
    (point.startsWith('metric.') && (policy.expose || policy.learn))
  const order = ['tasks.queue', 'tasks.item', 'flag.', 'metric.']
  const place = (point: string) => order.findIndex((start) => point.startsWith(start))
  return bound
    .filter(({ point }) => wanted(point))
    .sort((a, b) => place(a.point) - place(b.point))
    .map(({ point, source, value }) => ({ point, command: source, value }))
}

/** What the policy could run to change something, with the values that it would have. */
export function changingCommands(
  { root, store }: Pick<Place, 'root' | 'store'>,
  policy: Policy,
  reads: readonly Read[] = [],
): Command[] {
  const wanted = [
    ...(policy.move ? ['tasks.move'] : []),
    ...(policy.comment ? ['tasks.comment'] : []),
    ...(policy.learn?.followUps ? ['tasks.track'] : []),
  ]
  return [
    ...resolveBindings(root, store)
      .filter(({ point, channel }) => wanted.includes(point) && channel === 'command')
      .map(({ point, source }) => ({ point, command: source })),
    ...(policy.expose?.flags ?? []).map(({ flag, limit, change }) => {
      const now = percentOf(reads.find(({ point }) => point === flag)?.detail)
      return { point: flag, command: flagChange(flag, limit, { change }, now ?? 0) }
    }),
  ]
}

const tasks = (count: number) => `${count} ${count === 1 ? 'task' : 'tasks'}`

/** Runs each one once. What a command prints when it fails can have a secret, so it is not repeated. */
export async function runReads(place: Place, policy: Policy, now: number): Promise<Read[]> {
  const { root, env } = place
  const found: Read[] = []
  let first: { id: string; url: string } | undefined
  for (const { point, command, value } of readingCommands(place, policy)) {
    const add = (answered: boolean, detail: string) => found.push({ point, answered, detail })
    if (point === 'tasks.item') {
      if (!first) {
        add(true, 'not asked, because the queue gave no task')
        continue
      }
      const item = await readItem({ root, env }, command, first)
      if (item === null) add(false, `it did not say how task ${first.id} is`)
      else if (item === 'absent') add(false, `it does not find task ${first.id} of the queue`)
      else add(true, `task ${first.id} is ${item.state}`)
      continue
    }
    const result = await runCommand(command, {
      ...{ cwd: root, timeoutMs: LONGEST_MS, captureStdout: true },
      env: {
        ...env,
        // The days that a number is asked for, as at the last date of a change.
        WHOLELOOP_CHECKPOINT_FROM: new Date(now - DAY).toISOString(),
        WHOLELOOP_CHECKPOINT_TO: new Date(now).toISOString(),
        ...{ NO_COLOR: '1', FORCE_COLOR: '0', CI: '1' },
      },
    })
    const said = result.stdout ?? ''
    if (result.timedOut) add(false, 'it did not end in a minute')
    else if (result.exitCode !== 0) add(false, `it ended with code ${result.exitCode}`)
    else if (point === 'tasks.queue') {
      try {
        const queue = parseQueue(said).filter(({ unread }) => !unread)
        first = queue[0]
        add(true, tasks(queue.length))
      } catch {
        add(false, 'its answer is not a list of tasks')
      }
    } else {
      const reading = commandValue(said, value)
      const text = reading ? `${reading.value}${reading.unit ?? ''}` : ''
      if (!reading) add(false, 'its answer has no number')
      else if (point.startsWith('flag.') && percentOf(text) === null)
        add(false, `${text} is not a percentage`)
      else add(true, text)
    }
  }
  return found
}
