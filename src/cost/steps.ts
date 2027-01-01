// The steps of a run and what each cost, from its events and its client's session entries (#130).
// Pure: the command reads the files, this decides which entries belong to which step.
import type { SessionEntry, TokenUsage } from '../install/adapter.js'
import type { ClientSession, RunEvent } from '../state/events.js'
import { kindsOf, STEP, type StepKind, spanOf } from './kinds.js'

/** A stretch of a run that is measured as a whole. */
export interface Span {
  kind: StepKind
  first: string
  last: string
  /** The client sessions its events were recorded in. */
  sessions: ClientSession[]
  events: RunEvent[]
}

export interface Step {
  kind: StepKind
  /** The name used in the human report. */
  name: string
  number?: number
  /** The times of its first and last events. */
  first: string
  last: string
  /** Two steps can share one, such as a rollout and the reading for its checkpoint. */
  span: Span
  /** The next step goes on with the same span, from this moment. */
  until?: string
  events: RunEvent[]
}

/**
 * The steps of a run in order. What happens after an approval, such as a revision, is a step of its
 * own.
 */
export function runSteps(events: readonly RunEvent[]): Step[] {
  const steps: Step[] = []
  const kinds = kindsOf(events)
  let followUps = 0
  let approvals = 0
  for (const [index, event] of events.entries()) {
    const own = kinds[index]
    if (!own) continue
    let step = steps.at(-1)
    // A command already in flight can finish after the run was dropped (#177).
    if (step?.kind === 'drop') break
    const revision = event.type === 'plan.approved' && approvals > 0
    if (event.type === 'plan.approved') approvals += 1
    // Publishing a revision, or reading a metric for it, is part of that revision.
    const kind =
      revision || (own === 'plan' && step?.kind === 'revision' && STEP[event.type] !== 'plan')
        ? 'revision'
        : own
    const span = revision ? 'revision' : spanOf(event, step?.span.kind)
    const opens = !step || step.span.kind !== span || revision || event.type === 'build.reopened'
    if (!step || opens || step.kind !== kind) {
      if (event.type === 'build.reopened') followUps += 1
      const number = kind === 'revision' ? approvals - 1 : undefined
      const name =
        kind === 'follow-up'
          ? `follow-up ${followUps}`
          : kind === 'revision'
            ? `revision ${number}`
            : kind
      if (step && !opens) step.until = event.at
      step = {
        kind,
        name,
        ...(number === undefined ? {} : { number }),
        first: event.at,
        last: event.at,
        span:
          step && !opens
            ? step.span
            : { kind: span, first: event.at, last: event.at, sessions: [], events: [] },
        events: [],
      }
      steps.push(step)
    }
    step.last = event.at
    step.span.last = event.at
    step.events.push(event)
    step.span.events.push(event)
    const { session } = event
    const { sessions } = step.span
    if (
      session &&
      !sessions.some((known) => known.client === session.client && known.id === session.id)
    )
      sessions.push(session)
  }
  return steps
}

/** The skill a person runs to start each kind of step; release is a plain command. */
export const SKILL: Partial<Record<StepKind, string>> = {
  discover: 'wl-discover',
  frame: 'wl-frame',
  plan: 'wl-plan',
  build: 'wl-build',
  'follow-up': 'wl-build',
  rollout: 'wl-rollout',
  learn: 'wl-learn',
}

export interface Window {
  /** Inclusive start and exclusive end, in milliseconds. */
  from: number
  to: number
  sharedTurn?: true
  /** The window of the whole span, for a step that is a part of it. */
  whole?: Window
  /** The next step goes on from here, so the time until then counts too. */
  open?: true
}

const time = (entry: SessionEntry) => Date.parse(entry.at)

/**
 * The span of a step in its session: from the person's message that started it to the end of the
 * agent's turn holding its last event. The message is the one that invoked the step's skill when
 * there is one since the step before, since the learn skill may run a turn before the decision is
 * recorded; otherwise the last message before the first event.
 */
function naturalWindow(
  step: Span,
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
 * Each span's window. Two can share a turn, as a plan approved and built in one reply; the
 * earlier one then ends at its own last event and the later one starts there. `others` holds, for
 * each span, the times of other runs' events recorded in the same session, in order.
 */
function spanWindows(
  steps: readonly Span[],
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
    const previous = steps[index - 1] as Span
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

/**
 * Each step's window. A span is measured as a whole, and its parts are then cut at the message that
 * started the next one, or at the last event before it in a shared turn. `entries` and `others` have
 * one item for each step, which is the same for every part of a span.
 */
export function stepWindows(
  steps: readonly Step[],
  entries: readonly (readonly SessionEntry[] | null)[],
  others: readonly (readonly number[])[] = [],
  sameSession: (previous: number, current: number) => boolean = () => true,
): (Window | null)[] {
  const starts = steps.flatMap(({ span }, index) =>
    steps[index - 1]?.span === span ? [] : [index],
  )
  const spans = spanWindows(
    starts.map((index) => (steps[index] as Step).span),
    starts.map((index) => entries[index] ?? null),
    starts.map((index) => others[index] ?? []),
    (previous, current) => sameSession(starts[previous] ?? 0, starts[current] ?? 0),
  )
  let whole: Window | null = null
  let from = 0
  let shared = false
  return steps.map((step, index) => {
    const opens = starts.indexOf(index)
    if (opens >= 0) {
      whole = spans[opens] ?? null
      from = whole?.from ?? 0
      shared = whole?.sharedTurn ?? false
    }
    if (!whole || (opens >= 0 && !step.until)) return whole
    const { to } = whole
    const part: Window = { from, to, whole }
    if (step.until) {
      const [last, next] = [Date.parse(step.last), Date.parse(step.until)]
      const message = (entries[index] ?? [])
        .filter((entry) => entry.role === 'person' && time(entry) > last && time(entry) <= next)
        .at(-1)
      part.to = Math.min(to, Math.max(from, message ? time(message) : last))
      part.open = true
      if (shared || !message) part.sharedTurn = true
      shared = !message
      from = part.to
    } else if (shared) part.sharedTurn = true
    return part
  })
}

export interface Measure {
  /** Not rounded, because the parts of a span add up to it. */
  seconds: number
  activeSeconds: number
  messages: number
  toolCalls: number
  tokens: TokenUsage
  /** The models that answered in the conversation itself. A subagent can have another one. */
  models: string[]
  subagents?: Subagents
}

export interface Subagents {
  threads: Set<string>
  tokens: TokenUsage
}

/** A count that starts, new each time because others add to it. */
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

/**
 * What one step used of a session, without what belongs to others. The parts of one response count
 * once.
 */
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
  const models = new Set<string>()
  let toolCalls = 0
  for (const entry of inside) {
    if (entry.role !== 'agent') continue
    toolCalls += entry.toolCalls ?? 0
    // Every part of a split response repeats the usage; the last part holds the final count.
    const subagent = entry.subagent === true
    const thread = entry.subagentId ?? 'unknown'
    if (subagent) threads.add(thread)
    else if (entry.model && entry.usage) models.add(entry.model)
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
  const lastAt = window.open
    ? window.to
    : inside.length
      ? time(inside.at(-1) as SessionEntry)
      : window.from
  const skipped = [...excluded].sort((a, b) => a.from - b.from)
  return {
    seconds: elapsed(window.from, lastAt, skipped) / 1000,
    activeSeconds: workingTime(entries, window, skipped) / 1000,
    messages: inside.filter((entry) => entry.role === 'person').length,
    toolCalls,
    tokens,
    models: [...models],
    ...(threads.size ? { subagents: { threads, tokens: subagentTokens } } : {}),
  }
}

/**
 * The output tokens of these entries. A client can write one response in several lines and repeat its
 * whole use on each, so adding up the entries counts it several times.
 */
export const outputTokens = (entries: readonly SessionEntry[]) =>
  measure(entries, { from: Number.NEGATIVE_INFINITY, to: Number.POSITIVE_INFINITY }).tokens.output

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

/** Whether the model goes on after this entry, before the person writes again. */
function goesOn(entries: readonly SessionEntry[], index: number): boolean {
  for (let next = index + 1; next < entries.length; next += 1) {
    const role = entries[next]?.role
    if (role !== 'other') return role === 'agent'
  }
  return false
}

/**
 * Clip the active spans of complete turns to the step, keeping pauses between turns out. A turn ends
 * with the last answer of the model: a client can write an entry of its own just before the next
 * message, and a night between both would count as work.
 */
function workingTime(
  entries: readonly SessionEntry[],
  window: Window,
  excluded: readonly Window[],
) {
  let start = Math.min(window.from, entries[0] ? time(entries[0]) : window.from)
  let last = start
  let total = 0
  let answered = false
  const part = () => elapsed(Math.max(window.from, start), Math.min(window.to, last), excluded)
  for (const [index, entry] of entries.entries()) {
    const at = time(entry)
    if (entry.role === 'person') {
      total += part()
      if (at >= window.to) return total
      start = at
    }
    if (entry.role === 'person') answered = false
    if (entry.role === 'agent') answered = true
    // Without any answer it is a command that the person ran, and this is its output.
    if (entry.role !== 'other' || !answered || goesOn(entries, index)) last = at
    if (at >= window.to) break
  }
  return total + part()
}

/** Add to a count that already exists. */
export function addTokens(total: TokenUsage, more: TokenUsage): void {
  total.output += more.output
  total.input += more.input
  total.cacheWrite += more.cacheWrite
  total.cacheRead += more.cacheRead
}
