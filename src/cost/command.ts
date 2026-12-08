// wl cost <slug>: what each step of a run cost, in time, messages, tool calls and tokens, read
// from the client's own session files (#130). It changes nothing; money is left out because
// prices change and depend on the person's plan.
import { homedir } from 'node:os'
import { ADAPTERS } from '../../adapters/index.js'
import { loadRun } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import type { AdapterContext, SessionEntry, TokenUsage } from '../install/adapter.js'
import type { ClientSession } from '../state/events.js'
import { listRuns } from '../state/runs.js'
import { readRun } from '../state/store.js'
import {
  addTokens,
  type Measure,
  measure,
  noTokens,
  runSteps,
  type Step,
  stepWindows,
} from './steps.js'

const USAGE = 'wl cost <slug> [--json]'

/** Where a step's session came from: recorded on its events, found by time, or not at all. */
type Source = 'recorded' | 'found' | 'none'

interface Located {
  source: Source
  sessions: ClientSession[]
  entries: SessionEntry[] | null
  reason: string | null
}

/**
 * The session entries for one step. Events name their session since #129; for older steps the
 * adapters look for the client's sessions in the same repository around the step's events.
 */
function locate(step: Step, root: string, context: AdapterContext): Located {
  if (step.sessions.length) {
    const entries: SessionEntry[] = []
    const missing: string[] = []
    for (const session of step.sessions) {
      const read = ADAPTERS[session.client]?.readSession?.(session.id, context) ?? null
      if (read) entries.push(...read)
      else missing.push(session.id)
    }
    if (entries.length)
      return {
        source: 'recorded',
        sessions: step.sessions,
        entries: entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
        reason: null,
      }
    return {
      source: 'recorded',
      sessions: step.sessions,
      entries: null,
      reason: `the session it was recorded in, ${missing.join(', ')}, has no readable file`,
    }
  }
  for (const adapter of Object.values(ADAPTERS)) {
    const [id] =
      adapter.findSessions?.(root, new Date(step.first), new Date(step.last), context) ?? []
    const entries = id ? (adapter.readSession?.(id, context) ?? null) : null
    if (id && entries)
      return { source: 'found', sessions: [{ client: adapter.id, id }], entries, reason: null }
  }
  return {
    source: 'none',
    sessions: [],
    entries: null,
    reason: 'no session was recorded with it, and no client session in this repository covers it',
  }
}

export interface StepCost {
  step: string
  from: string
  to: string
  source: Source
  sessions: ClientSession[]
  /** From the session when it was read, otherwise from the first to the last event. */
  seconds: number
  messages: number | null
  toolCalls: number | null
  tokens: TokenUsage | null
  reason: string | null
}

/** What the sessions hold between two steps that belongs to neither, such as a clean-up turn. */
export interface Between {
  turns: number
  outputTokens: number
}

/** An event of another run in the same repository, with the session it was recorded in. */
export interface OtherEvent {
  at: number
  session: string | null
}

/**
 * The times of other runs' events that share a step's session, which bound its window (#153). A
 * session found by time can only be matched by events that recorded none.
 */
function othersFor(found: Located, others: readonly OtherEvent[]): number[] {
  const ids = new Set(found.sessions.map((session) => session.id))
  return others
    .filter((event) => (event.session === null ? found.source === 'found' : ids.has(event.session)))
    .map((event) => event.at)
    .sort((a, b) => a - b)
}

export function costSteps(
  steps: readonly Step[],
  located: readonly Located[],
  others: readonly OtherEvent[] = [],
): { costs: StepCost[]; between: Between } {
  const windows = stepWindows(
    steps,
    located.map((item) => item.entries),
    located.map((item) => othersFor(item, others)),
  )
  // Only a gap read from one session is counted: between two sessions there is nothing to read.
  const between: Between = { turns: 0, outputTokens: 0 }
  windows.forEach((window, index) => {
    const next = windows[index + 1]
    const entries = located[index]?.entries
    const same = located[index]?.sessions[0]?.id === located[index + 1]?.sessions[0]?.id
    if (!window || !next || !entries || !same || next.from <= window.to) return
    const gap = measure(entries, { from: window.to, to: next.from })
    between.turns += gap.messages
    between.outputTokens += gap.tokens.output
  })
  const costs = steps.map((step, index) => {
    const found = located[index] as Located
    const window = windows[index]
    const measured: Measure | null = found.entries && window ? measure(found.entries, window) : null
    return {
      step: step.name,
      from: window ? new Date(window.from).toISOString() : step.first,
      to: step.last,
      source: found.source,
      sessions: found.sessions,
      seconds:
        measured?.seconds ?? Math.round((Date.parse(step.last) - Date.parse(step.first)) / 1000),
      messages: measured?.messages ?? null,
      toolCalls: measured?.toolCalls ?? null,
      tokens: measured?.tokens ?? null,
      reason: found.reason,
    }
  })
  return { costs, between }
}

export function costTotal(costs: readonly StepCost[]) {
  const tokens = noTokens()
  let messages = 0
  let toolCalls = 0
  for (const cost of costs) {
    if (cost.tokens) addTokens(tokens, cost.tokens)
    messages += cost.messages ?? 0
    toolCalls += cost.toolCalls ?? 0
  }
  // With nothing read, a total of zero would claim a measurement that never happened.
  const known = costs.some((cost) => cost.tokens)
  return {
    seconds: costs.reduce((sum, cost) => sum + cost.seconds, 0),
    messages: known ? messages : null,
    toolCalls: known ? toolCalls : null,
    tokens: known ? tokens : null,
  }
}

export function duration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

export function count(value: number): string {
  if (value < 1000) return String(value)
  if (value < 1_000_000) return `${(value / 1000).toFixed(1)}k`
  return `${(value / 1_000_000).toFixed(1)}M`
}

/** Names as prose: a, b and c. */
function listed(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

export function formatCost(
  slug: string,
  costs: readonly StepCost[],
  between: Between = { turns: 0, outputTokens: 0 },
): string {
  const header = [
    'Step',
    'Time',
    'Messages',
    'Tools',
    'Output',
    'Input',
    'Cache write',
    'Cache read',
  ]
  const row = (
    name: string,
    cost: Omit<StepCost, 'step' | 'from' | 'to' | 'source' | 'sessions' | 'reason'>,
  ) => [
    name,
    duration(cost.seconds),
    cost.messages === null ? '?' : String(cost.messages),
    cost.toolCalls === null ? '?' : String(cost.toolCalls),
    ...(cost.tokens
      ? [cost.tokens.output, cost.tokens.input, cost.tokens.cacheWrite, cost.tokens.cacheRead].map(
          count,
        )
      : ['?', '?', '?', '?']),
  ]
  const rows = [
    header,
    ...costs.map((cost) => row(cost.step, cost)),
    // Named for what it adds up, so it is not read as the cost of the whole session (#142).
    row('Steps', costTotal(costs)),
  ]
  const widths = header.map((_, column) =>
    Math.max(...rows.map((cells) => (cells[column] ?? '').length)),
  )
  const lines = rows.map((cells) =>
    cells
      .map((cell, column) =>
        column === 0 ? cell.padEnd(widths[0] ?? 0) : cell.padStart(widths[column] ?? 0),
      )
      .join('  ')
      .trimEnd(),
  )
  // Steps found in the same session share one note: a run recorded before #129 has every step so.
  const found = new Map<string, string[]>()
  for (const cost of costs)
    if (cost.source === 'found' && !cost.reason) {
      const id = cost.sessions[0]?.id ?? ''
      found.set(id, [...(found.get(id) ?? []), cost.step])
    }
  const notes = [
    ...[...found].map(
      ([id, names]) =>
        `${listed(names)}: read from session ${id}, found by repository and time because no session was recorded with ${names.length === 1 ? 'it' : 'them'}. Each step's span comes from its recorded events either way.`,
    ),
    ...costs.flatMap((cost) =>
      cost.reason
        ? [`${cost.step}: unknown, ${cost.reason}. Its time is from its first to its last event.`]
        : [],
    ),
  ]
  return [
    `Cost of ${slug}, from the client's session files:`,
    '',
    ...lines,
    ...(between.turns || between.outputTokens
      ? [
          `Between steps, in no row: ${between.turns === 1 ? '1 turn' : `${between.turns} turns`}, ${count(between.outputTokens)} output tokens.`,
        ]
      : []),
    ...(notes.length ? ['', ...notes] : []),
    ...(costs.some((cost) => cost.reason) ? ['The Steps row leaves out what is unknown.'] : []),
  ].join('\n')
}

export const costCommand: Command = {
  summary: 'Report what each step of a run cost, from the client session files',
  usage: [USAGE],
  async run(args, io) {
    const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
    const { root, store, run } = loadRun(io, positionals[0], USAGE)
    const context: AdapterContext = { home: io.env.HOME || homedir(), env: io.env, root }
    const steps = runSteps(readRun(store, run.id))
    const others = listRuns(store, { repo: run.repo })
      .filter((other) => other.id !== run.id)
      .flatMap((other) =>
        readRun(store, other.id).map((event) => ({
          at: Date.parse(event.at),
          session: event.session?.id ?? null,
        })),
      )
    const { costs, between } = costSteps(
      steps,
      steps.map((step) => locate(step, run.repo, context)),
      others,
    )
    if (values.json)
      printJson(io, 'wholeloop/cost@1', {
        run: run.id,
        slug: run.slug,
        steps: costs,
        total: costTotal(costs),
        between,
      })
    else io.out(formatCost(run.slug, costs, between))
    return EXIT.ok
  },
}
