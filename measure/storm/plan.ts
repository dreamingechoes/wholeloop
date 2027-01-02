// What happens in a storm (#797): a number decides the tasks, what fails in each one and when. Nothing here
// reads a clock or the computer, so the same number gives the same storm everywhere.

/** What a client does wrong in one turn of a task. */
const CLIENT = ['fails', 'silent', 'spends'] as const
/** What the code host does wrong, once, when somebody asks for a change. */
const HOST = ['refuses', 'loses', 'late'] as const
/** What happens to the task itself. */
const TASK = ['damaged', 'closed', 'changed', 'stranger'] as const
const STEPS = ['plan', 'build'] as const
export const CHANGES = ['create', 'ready', 'merge'] as const

export type Change = (typeof CHANGES)[number]
export type Fault =
  | `${(typeof CLIENT)[number] | 'ends'}-${(typeof STEPS)[number]}`
  | `${(typeof HOST)[number] | 'ends'}-${Change}`
  | (typeof TASK)[number]

/** A moment around a change on the code host in which the power can go (#798). No storm has one by itself. */
export const MOMENTS = ['before', 'asked', 'done', 'told'] as const
export type Cut = `cut-${(typeof MOMENTS)[number]}-${Change}`

/** Every fault that a storm can have, in an order that never depends on anything. */
export const FAULTS: readonly Fault[] = [
  ...[...CLIENT, 'ends' as const].flatMap((how) => STEPS.map((step) => `${how}-${step}` as const)),
  ...[...HOST, 'ends' as const].flatMap((how) => CHANGES.map((what) => `${how}-${what}` as const)),
  ...TASK,
]

export interface StormTask {
  id: number
  faults: (Fault | Cut)[]
}

/** One project with its queue. The ones of a storm do not know of each other, so several run at once. */
export interface Queue {
  tasks: StormTask[]
  /** The looks at the queue whose answer comes cut. */
  cut: number[]
  /** The policy ends while this task is being built. */
  policyEnds?: number
}

export interface Storm {
  seed: number
  queues: Queue[]
}

/** A small generator with 32 bits of state, because the one of the language takes no seed. */
export function numbers(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), state | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
}

const IN_A_QUEUE = 10

/** The storm of this number. Once it has as many tasks as faults, every fault is in it. */
export function stormOf(seed: number, tasks: number): Storm {
  const next = numbers(seed)
  const below = (limit: number) => Math.floor(next() * limit)
  /** All of them first, and then any. About one task in four goes without a fault. */
  const waiting: Fault[] = [...FAULTS]
  const fault = () => {
    const [chosen] = waiting.splice(below(waiting.length), 1)
    return chosen ?? FAULTS[below(FAULTS.length)] ?? 'damaged'
  }
  const queues: Queue[] = []
  for (let first = 1; first <= tasks; first += IN_A_QUEUE) {
    const size = Math.min(IN_A_QUEUE, tasks - first + 1)
    const own: StormTask[] = Array.from({ length: size }, (_, index) => {
      const left = tasks - (first + index) + 1
      const calm = left > waiting.length && next() < 0.25
      const faults = calm ? [] : [fault()]
      if (!calm && next() < 0.2) faults.push(fault())
      return { id: first + index, faults: [...new Set(faults)] }
    })
    const ends = next() < 0.2 ? own[size - 1 - below(Math.ceil(size / 3))]?.id : undefined
    queues.push({
      tasks: own,
      cut: [1 + below(4), 5 + below(8)],
      ...(ends === undefined ? {} : { policyEnds: ends }),
    })
  }
  return { seed, queues }
}
