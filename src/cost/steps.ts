// The steps of a run and what each cost, from its events and its client's session entries (#130).
// Pure: the command reads the files, this decides which entries belong to which step.
import type { SessionEntry, TokenUsage } from '../install/adapter.js'
import type { ClientSession, RunEvent } from '../state/events.js'

export type StepKind =
  | 'discover'
  | 'frame'
  | 'plan'
  | 'revision'
  | 'build'
  | 'follow-up'
  | 'release'
  | 'learn'
  | 'drop'

export interface Step {
  kind: StepKind
  /** The name used in the human report. */
  name: string
  number?: number
  /** The times of its first and last events. */
  first: string
  last: string
  /** The client sessions its events were recorded in. */
  sessions: ClientSession[]
  events: RunEvent[]
}

function kindOf(event: RunEvent, current: StepKind | undefined): StepKind {
  switch (event.type) {
    // Researching a question is a step of its own, before any frame or plan (#254).
    case 'discover.started':
    case 'discover.checked':
    case 'discover.finished':
      return 'discover'
    // Framing a problem and deciding on it is a step of its own, before any plan (#242).
    case 'frame.started':
    case 'frame.decided':
      return 'frame'
    case 'plan.started':
    case 'plan.checked':
    case 'plan.approved':
      return 'plan'
    // Publishing belongs to the planning around it, which can be a revision.
    case 'plan.publication-shown':
    case 'plan.published':
      return current ?? 'plan'
    case 'build.reopened':
      return 'follow-up'
    case 'pr.merged':
      return 'release'
    case 'learn.checked':
    case 'learn.checkpoint':
    case 'learn.recorded':
      return 'learn'
    case 'run.dropped':
      return 'drop'
    default:
      // Checks, notes, commits and pull request updates belong to the build they happen in.
      return current === 'follow-up' ? 'follow-up' : 'build'
  }
}

const CHECKING: ReadonlySet<RunEvent['type']> = new Set([
  'discover.verifying',
  'discover.result',
  'discover.verified',
])

export function runSteps(events: readonly RunEvent[]): Step[] {
  const steps: Step[] = []
  let followUps = 0
  let approvals = 0
  for (const event of events) {
    if (event.type.startsWith('headless.') || event.type.startsWith('factory.')) continue
    // A check runs in a conversation of its own, and what it spent is reported apart (#456).
    if (CHECKING.has(event.type)) continue
    let step = steps.at(-1)
    // A command already in flight can finish after the run was dropped (#177).
    if (step?.kind === 'drop') break
    const revision = event.type === 'plan.approved' && approvals > 0
    if (event.type === 'plan.approved') approvals += 1
    const kind = revision ? 'revision' : kindOf(event, step?.kind)
    if (!step || step.kind !== kind || revision || event.type === 'build.reopened') {
      if (kind === 'follow-up') followUps += 1
      const number = revision ? approvals - 1 : undefined
      const name =
        kind === 'follow-up' ? `follow-up ${followUps}` : revision ? `revision ${number}` : kind
      step = {
        kind,
        name,
        ...(number === undefined ? {} : { number }),
        first: event.at,
        last: event.at,
        sessions: [],
        events: [],
      }
      steps.push(step)
    }
    step.last = event.at
    step.events.push(event)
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
  discover: 'wl-discover',
  frame: 'wl-frame',
  plan: 'wl-plan',
  build: 'wl-build',
  'follow-up': 'wl-build',
  learn: 'wl-learn',
}

export interface Window {
  /** Inclusive start and exclusive end, in milliseconds. */
  from: number
  to: number
  sharedTurn?: true
}

const time = (entry: SessionEntry) => Date.parse(entry.at)

/**
 * The span of a step in its session: from the person's message that started it to the end of the
 * agent's turn holding its last event. The message is the one that invoked the step's skill when
 * there is one since the step before, since the learn skill may run a turn before the decision is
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
    (skill &&
      [...before].reverse().find((entry) => entry.skill === skill && time(entry) > previousLast)) ||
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
    from: earlier !== undefined && earlier > from ? (reply ? time(reply) : first) : from,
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
  sameSession: (previous: number, current: number) => boolean = () => true,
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
    if (!before || !current || !sameSession(index - 1, index) || current.from >= before.to) continue
    const previous = steps[index - 1] as Step
    const last = Date.parse(previous.last)
    // The merge event ends release. A logged entry at that instant belongs to release too.
    const boundary = Math.max(last + (previous.kind === 'release' ? 1 : 0), current.from)
    const first = Date.parse(steps[index]?.first ?? '')
    if (
      !(entries[index] ?? []).some(
        (entry) => entry.role === 'person' && time(entry) > last && time(entry) <= first,
      )
    ) {
      before.sharedTurn = true
      current.sharedTurn = true
    }
    before.to = boundary
    current.from = boundary
  }
  return windows
}

export interface Measure {
  seconds: number
  activeSeconds: number
  messages: number
  toolCalls: number
  tokens: TokenUsage
  subagents?: Subagents
}

export interface Subagents {
  threads: Set<string>
  tokens: TokenUsage
}

export const noTokens = (): TokenUsage => ({ output: 0, input: 0, cacheWrite: 0, cacheRead: 0 })

/** What the entries in a window cost; a response split over several entries counts once. */
/** The turn containing the first event through the turn containing the last one (#188). */
export function turnSpan(entries: readonly SessionEntry[], first: number, last: number): Window {
  const person = entries.filter((entry) => entry.role === 'person')
  const opener = person.filter((entry) => time(entry) <= first).at(-1)
  const next = person.find((entry) => time(entry) > last)
  const final = entries.at(-1)
  return {
    from: opener ? time(opener) : first,
    to: next ? time(next) : (final ? Math.max(last, time(final)) : last) + 1,
  }
}

export function measure(
  entries: readonly SessionEntry[],
  window: Window,
  excluded: readonly Window[] = [],
): Measure {
  const inside = entries.filter((entry) => {
    const at = time(entry)
    return (
      at >= window.from &&
      at < window.to &&
      !excluded.some((skip) => at >= skip.from && at < skip.to)
    )
  })
  const responses = new Map<string, { usage: TokenUsage; subagent: boolean }>()
  const threads = new Set<string>()
  let toolCalls = 0
  for (const entry of inside) {
    if (entry.role !== 'agent') continue
    toolCalls += entry.toolCalls ?? 0
    // Every part of a split response repeats the usage; the last part holds the final count.
    const subagent = entry.subagent === true
    const thread = entry.subagentId ?? 'unknown'
    if (subagent) threads.add(thread)
    if (entry.usage) {
      const message = entry.message ?? entry.at
      responses.set(subagent ? `${thread}\0${message}` : message, { usage: entry.usage, subagent })
    }
  }
  const tokens = noTokens()
  const subagentTokens = noTokens()
  for (const { usage, subagent } of responses.values()) {
    addTokens(tokens, usage)
    if (subagent) addTokens(subagentTokens, usage)
  }
  const lastAt = inside.length ? time(inside.at(-1) as SessionEntry) : window.from
  const skipped = [...excluded].sort((a, b) => a.from - b.from)
  return {
    seconds: Math.round(elapsed(window.from, lastAt, skipped) / 1000),
    activeSeconds: Math.round(workingTime(entries, window, skipped) / 1000),
    messages: inside.filter((entry) => entry.role === 'person').length,
    toolCalls,
    tokens,
    ...(threads.size ? { subagents: { threads, tokens: subagentTokens } } : {}),
  }
}

function elapsed(from: number, to: number, excluded: readonly Window[]): number {
  let end = from
  let skipped = 0
  for (const skip of excluded) {
    const through = Math.min(to, skip.to)
    skipped += Math.max(0, through - Math.max(end, skip.from))
    end = Math.max(end, through)
  }
  return Math.max(0, to - from - skipped)
}

/** Clip the active spans of complete turns to the step, keeping pauses between turns out. */
function workingTime(
  entries: readonly SessionEntry[],
  window: Window,
  excluded: readonly Window[],
) {
  let start = Math.min(window.from, entries[0] ? time(entries[0]) : window.from)
  let last = start
  let total = 0
  const part = () => elapsed(Math.max(window.from, start), Math.min(window.to, last), excluded)
  for (const entry of entries) {
    const at = time(entry)
    if (entry.role === 'person') {
      total += part()
      if (at >= window.to) return total
      start = at
    }
    last = at
    if (last >= window.to) break
  }
  return total + part()
}

export function addTokens(total: TokenUsage, more: TokenUsage): void {
  total.output += more.output
  total.input += more.input
  total.cacheWrite += more.cacheWrite
  total.cacheRead += more.cacheRead
}
