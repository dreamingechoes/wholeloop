// The steps of a run and what each cost, from its events and its client's session entries (#130).
// Pure: the command reads the files, this decides which entries belong to which step.
import type { SessionEntry, TokenUsage } from '../install/adapter.js'
import type { ClientSession, RunEvent } from '../state/events.js'

export type StepKind = 'plan' | 'build' | 'follow-up' | 'release' | 'learn' | 'drop'

export interface Step {
  kind: StepKind
  /** plan, build, follow-up 1, release, learn or drop. */
  name: string
  /** The times of its first and last events. */
  first: string
  last: string
  /** The client sessions its events were recorded in. */
  sessions: ClientSession[]
}

function kindOf(event: RunEvent, current: StepKind | undefined): StepKind {
  switch (event.type) {
    case 'plan.started':
    case 'plan.approved':
      return 'plan'
    case 'build.reopened':
      return 'follow-up'
    case 'pr.merged':
      return 'release'
    case 'learn.checked':
    case 'learn.recorded':
      return 'learn'
    case 'run.dropped':
      return 'drop'
    default:
      // Checks, notes, commits and pull request updates belong to the build they happen in.
      return current === 'follow-up' ? 'follow-up' : 'build'
  }
}

export function runSteps(events: readonly RunEvent[]): Step[] {
  const steps: Step[] = []
  let followUps = 0
  for (const event of events) {
    let step = steps.at(-1)
    // A command already in flight can finish after the run was dropped (#177).
    if (step?.kind === 'drop') break
    const kind = kindOf(event, step?.kind)
    if (!step || step.kind !== kind || event.type === 'build.reopened') {
      if (kind === 'follow-up') followUps += 1
      const name = kind === 'follow-up' ? `follow-up ${followUps}` : kind
      step = { kind, name, first: event.at, last: event.at, sessions: [] }
      steps.push(step)
    }
    step.last = event.at
    const session = event.session
    if (
      session &&
      !step.sessions.some((known) => known.client === session.client && known.id === session.id)
    )
      step.sessions.push(session)
  }
  return steps
}

/** The skill a person runs to start each kind of step; release is a plain command. */
const SKILL: Partial<Record<StepKind, string>> = {
  plan: 'wl-plan',
  build: 'wl-build',
  'follow-up': 'wl-build',
  learn: 'wl-learn',
}

export interface Window {
  /** Inclusive start and exclusive end, in milliseconds. */
  from: number
  to: number
}

const time = (entry: SessionEntry) => Date.parse(entry.at)

/**
 * The span of a step in its session: from the person's message that started it to the end of the
 * agent's turn holding its last event. The message is the one that invoked the step's skill when
 * there is one since the step before, since `/wl-learn` may run a turn before the decision is
 * recorded; otherwise the last message before the first event.
 */
function naturalWindow(
  step: Step,
  entries: readonly SessionEntry[],
  previousLast: number,
  others: readonly number[],
): Window | null {
  if (!entries.length) return null
  const first = Date.parse(step.first)
  const last = Date.parse(step.last)
  const before = entries.filter((entry) => entry.role === 'person' && time(entry) <= first)
  const skill = SKILL[step.kind]
  const opener =
    [...before].reverse().find((entry) => entry.skill === skill && time(entry) > previousLast) ??
    before.at(-1)
  const from = opener ? time(opener) : first
  const next = entries.find((entry) => entry.role === 'person' && time(entry) > last)
  const inTurn = entries.filter(
    (entry) => time(entry) >= last && (!next || time(entry) < time(next)),
  )
  const end = inTurn.length ? time(inTurn.at(-1) as SessionEntry) : last
  // With steps chained, one turn can hold work of several runs (#153): the step starts no earlier
  // than another run's last event before it, at the person's next message if there is one, and
  // ends no later than another run's next event.
  const earlier = others.filter((at) => at < first).at(-1)
  const after = others.find((at) => at > last)
  const reply = before.find((entry) => earlier !== undefined && time(entry) > earlier)
  return {
    from: earlier !== undefined && earlier > from ? (reply ? time(reply) : earlier) : from,
    to: after !== undefined && after < end + 1 ? after : end + 1,
  }
}

/**
 * Each step's window. Two steps can share a turn, as a plan approved and built in one reply; the
 * earlier one then ends at its own last event and the later one starts there. `others` holds, for
 * each step, the times of other runs' events recorded in the same session, in order.
 */
export function stepWindows(
  steps: readonly Step[],
  entries: readonly (readonly SessionEntry[] | null)[],
  others: readonly (readonly number[])[] = [],
): (Window | null)[] {
  const windows = steps.map((step, index) => {
    const list = entries[index]
    const previous = steps[index - 1]
    return list
      ? naturalWindow(
          step,
          list,
          previous ? Date.parse(previous.last) : Number.NEGATIVE_INFINITY,
          others[index] ?? [],
        )
      : null
  })
  for (let index = 1; index < windows.length; index += 1) {
    const before = windows[index - 1]
    const current = windows[index]
    if (!before || !current || current.from >= before.to) continue
    const boundary = Math.max(Date.parse(steps[index - 1]?.last ?? ''), current.from)
    before.to = boundary
    current.from = boundary
  }
  return windows
}

export interface Measure {
  seconds: number
  messages: number
  toolCalls: number
  tokens: TokenUsage
}

export const noTokens = (): TokenUsage => ({ output: 0, input: 0, cacheWrite: 0, cacheRead: 0 })

/** What the entries in a window cost; a response split over several entries counts once. */
export function measure(entries: readonly SessionEntry[], window: Window): Measure {
  const inside = entries.filter((entry) => time(entry) >= window.from && time(entry) < window.to)
  const responses = new Map<string, TokenUsage>()
  let toolCalls = 0
  for (const entry of inside) {
    if (entry.role !== 'agent') continue
    toolCalls += entry.toolCalls ?? 0
    // Every part of a split response repeats the usage; the last part holds the final count.
    if (entry.usage) responses.set(entry.message ?? entry.at, entry.usage)
  }
  const tokens = noTokens()
  for (const usage of responses.values()) addTokens(tokens, usage)
  const lastAt = inside.length ? time(inside.at(-1) as SessionEntry) : window.from
  return {
    seconds: Math.max(0, Math.round((lastAt - window.from) / 1000)),
    messages: inside.filter((entry) => entry.role === 'person').length,
    toolCalls,
    tokens,
  }
}

export function addTokens(total: TokenUsage, more: TokenUsage): void {
  total.output += more.output
  total.input += more.input
  total.cacheWrite += more.cacheWrite
  total.cacheRead += more.cacheRead
}
