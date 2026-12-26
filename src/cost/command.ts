// wl cost <slug>: what each step of a run cost, in time, messages, tool calls and tokens, read
// from the client's own session files (#130). It changes nothing; money is left out because
// prices change and depend on the person's plan.

import { homedir } from 'node:os'
import { ADAPTERS } from '../../adapters/index.js'
import { sessionEntries } from '../agent/records.js'
import { loadRun } from '../build/context.js'
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { detectSession, missingSessionAdapter } from '../cli/session.js'
import type { stepCost } from '../contracts/forecast.js'
import type { angleCost } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import { STANDARD } from '../guides/files.js'
import type { AdapterContext, SessionEntry, TokenUsage } from '../install/adapter.js'
import { type Move, movedLine } from '../run/escalation.js'
import { count } from '../shared/count.js'
import { HEADLESS } from '../shared/headless.js'
import type { ClientSession, RunEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { type ReviewSession, readReviews } from '../state/reviews.js'
import { listRuns } from '../state/runs.js'
import { readRun } from '../state/store.js'
import { angleRowLines, angleRows, reviewTurns } from './angles.js'
import { difficultyLines, difficultyRows, ENOUGH, sessionBuilds } from './difficulty.js'
import { modelCosts, modelLine } from './models.js'
import { forecastLines, forecastResults } from './outlook.js'
import { angleCostLines, angleCosts, readerTurns } from './readers.js'
import { costRows } from './rows.js'
import {
  addTokens,
  type Measure,
  measure,
  noTokens,
  runSteps,
  type Span,
  type Step,
  type Subagents,
  stepWindows,
  turnSpan,
  type Window,
} from './steps.js'
import { ownTurns, type SessionRead, waits } from './turns.js'

const USAGE = 'wl cost [<slug>] [--json]'
const BY_USAGE = 'wl cost --by <difficulty|angle> [--json]'

/** Where a step's session came from: recorded on its events, found by time, or not at all. */
type Source = 'recorded' | 'found' | 'none'

interface Located {
  source: Source
  sessions: ClientSession[]
  entries: SessionEntry[] | null
  /** The same entries, by the session that has them. */
  reads?: SessionRead[]
  reason: string | null
}

/**
 * The session entries for one step. Events name their session since #129; for older steps the
 * adapters look for the client's sessions in the same repository around the step's events.
 */
function locate(span: Span, root: string, context: AdapterContext): Located {
  if (span.sessions.length) {
    const reads: SessionRead[] = []
    const missing: string[] = []
    for (const session of span.sessions) {
      const reason = missingSessionAdapter(session)
      if (reason) return { source: 'recorded', sessions: span.sessions, entries: null, reason }
      const read = sessionEntries(session.client, session.id, context)
      if (read) reads.push({ id: session.id, entries: read })
      else missing.push(session.id)
    }
    const entries = reads.flatMap((read) => read.entries)
    if (entries.length)
      return {
        source: 'recorded',
        sessions: span.sessions,
        reads,
        entries: entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
        reason: null,
      }
    return {
      source: 'recorded',
      sessions: span.sessions,
      entries: null,
      reason: `the session it was recorded in, ${missing.join(', ')}, has no readable file`,
    }
  }
  for (const adapter of Object.values(ADAPTERS)) {
    const [id] =
      adapter.findSessions?.(root, new Date(span.first), new Date(span.last), context) ?? []
    const entries = id ? (adapter.readSession?.(id, context) ?? null) : null
    if (id && entries)
      return {
        ...{ source: 'found', sessions: [{ client: adapter.id, id }], entries, reason: null },
        reads: [{ id: null, entries }],
      }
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
  number?: number
  from: string
  to: string
  source: Source
  sessions: ClientSession[]
  /** From the session when it was read, otherwise from the first to the last event. */
  seconds: number
  activeSeconds: number | null
  sharedTurn?: true
  messages: number | null
  toolCalls: number | null
  tokens: TokenUsage | null
  models?: string[]
  /** The guides that it read, in order (#583). */
  guides?: string[]
  subagents?: Subagents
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
  step?: string
}

/**
 * The times of other runs' events that share a step's session, which bound its window (#153). A
 * session found by time can only be matched by events that recorded none.
 */
function othersFor(found: Located, others: readonly OtherEvent[]): OtherEvent[] {
  const ids = new Set(found.sessions.map((session) => session.id))
  return others
    .filter((event) => (event.session === null ? found.source === 'found' : ids.has(event.session)))
    .sort((a, b) => a.at - b.at)
}

/** The times of each step of another run, by the session where they were recorded. */
function otherSteps(events: readonly OtherEvent[]) {
  const groups = new Map<string, { session: string | null; times: number[] }>()
  for (const { at, session, step } of events) {
    if (step === undefined) continue
    const key = `${session ?? ''}:${step}`
    groups.set(key, { session, times: [...(groups.get(key)?.times ?? []), at] })
  }
  return [...groups.values()]
}

function otherSpans(entries: readonly SessionEntry[], events: readonly OtherEvent[]) {
  return otherSteps(events).map(({ times }) => ({
    ...turnSpan(entries, times[0] ?? 0, times.at(-1) ?? 0),
    times,
  }))
}

/** Leave intervening turns to their owner. A shared turn splits at the events within it. */
function excludedTurns(
  entries: readonly SessionEntry[],
  step: Span,
  others: ReturnType<typeof otherSpans>,
  window: Window,
): Window[] {
  const own = step.events.map((event) => Date.parse(event.at))
  const opener = Date.parse(step.first)
  const person = entries
    .filter((entry) => entry.role === 'person')
    .map((entry) => Date.parse(entry.at))
  const from = person.filter((at) => at <= window.from).at(-1) ?? window.from
  const edges = [from, ...person.filter((at) => at > from && at < window.to), window.to]
  return edges.slice(0, -1).flatMap((start, index) => {
    const to = edges[index + 1] ?? window.to
    const within = (at: number) => at >= start && at < to
    const possible = others.filter((span) => span.from < to && span.to > start)
    if (!possible.length) return []
    const foreign = possible.flatMap((span) => span.times.filter(within))
    const current = own.filter(within)
    if (!current.length)
      return foreign.length || possible.some((span) => (span.times[0] ?? 0) > opener)
        ? [{ from: start, to }]
        : []
    if (!foreign.length) return []
    const anchors = [
      ...foreign.map((at) => ({ at, other: true })),
      ...current.map((at) => ({ at, other: false })),
    ].sort((a, b) => a.at - b.at)
    return anchors.flatMap((anchor, i) =>
      anchor.other ? [{ from: i ? anchor.at : start, to: anchors[i + 1]?.at ?? to }] : [],
    )
  })
}

/** Rounds the parts of a span so that together they are the span rounded once. */
function wholeSeconds() {
  let current: Span | undefined
  let rest = 0
  return (span: Span, exact: number) => {
    if (span !== current) rest = 0
    current = span
    const whole = Math.round(exact + rest)
    rest += exact - whole
    return whole
  }
}

export function costSteps(
  steps: readonly Step[],
  located: readonly Located[],
  others: readonly OtherEvent[] = [],
): { costs: StepCost[]; between: Between } {
  // What waits for days counts its own turns. The parts of a span share the turns that bound it.
  const spans = new Map(
    steps.map(({ span }, index) => {
      const parts = steps.filter((step) => step.span === span)
      const { reads } = located[index] ?? {}
      return [span, reads && parts.every(({ kind }) => waits(kind)) ? ownTurns(parts, reads) : null]
    }),
  )
  const read = located.map((item, index) => {
    const own = spans.get(steps[index]?.span as Span)
    return own ? { ...item, entries: own.entries } : item
  })
  const shared = located.map((item, index) => {
    const own = spans.get(steps[index]?.span as Span)
    const events = othersFor(item, others)
    return own ? events.filter((event) => own.holds(event)) : events
  })
  const windows = stepWindows(
    steps,
    read.map((item) => item.entries),
    shared.map((events) => events.map((event) => event.at)),
    (previous, current) =>
      located[previous]?.sessions.some((a) =>
        located[current]?.sessions.some((b) => a.id === b.id && a.client === b.client),
      ) ?? false,
  )
  const occupied = read.map((item, index) => otherSpans(item.entries ?? [], shared[index] ?? []))
  // Only a gap read from one session is counted: between two sessions there is nothing to read.
  const between: Between = { turns: 0, outputTokens: 0 }
  windows.forEach((window, index) => {
    const next = windows[index + 1]
    const entries = located[index]?.entries
    const same = located[index]?.sessions[0]?.id === located[index + 1]?.sessions[0]?.id
    if (!window || !next || !entries || !same || next.from <= window.to) return
    const gap = measure(entries, { from: window.to, to: next.from }, occupied[index])
    between.turns += gap.messages
    between.outputTokens += gap.tokens.output
  })
  const seconds = wholeSeconds()
  const activeSeconds = wholeSeconds()
  const costs = steps.map((step, index) => {
    const found = located[index] as Located
    const window = windows[index]
    const entries = read[index]?.entries
    const own = waits(step.kind) && found.reads ? ownTurns([step], found.reads) : null
    const measured: Measure | null =
      entries && window
        ? measure(
            own?.entries ?? entries,
            window,
            excludedTurns(entries, step.span, occupied[index] ?? [], window.whole ?? window),
          )
        : null
    if (own && window) {
      // They belong to other work, or to nothing that says which change it was about.
      const busy = otherSteps(othersFor(found, others)).map(({ session, times }) => ({
        ...{ session, first: times[0] ?? 0, last: times.at(-1) ?? 0 },
      }))
      const left = measure(own.rest(busy), window)
      between.turns += left.messages
      between.outputTokens += left.tokens.output
    }
    return {
      step: step.number === undefined ? step.name : step.kind,
      ...(step.number === undefined ? {} : { number: step.number }),
      from: window ? new Date(window.from).toISOString() : step.first,
      to: step.last,
      source: found.source,
      sessions: found.sessions,
      seconds: seconds(
        step.span,
        measured?.seconds ?? (Date.parse(step.until ?? step.last) - Date.parse(step.first)) / 1000,
      ),
      activeSeconds: measured && activeSeconds(step.span, measured.activeSeconds),
      ...(window?.sharedTurn ? { sharedTurn: true as const } : {}),
      messages: measured?.messages ?? null,
      toolCalls: measured?.toolCalls ?? null,
      tokens: measured?.tokens ?? null,
      ...(measured?.models.length ? { models: measured.models } : {}),
      ...(measured?.subagents ? { subagents: measured.subagents } : {}),
      reason: found.reason,
    }
  })
  return { costs, between }
}

export function costTotal(costs: readonly StepCost[]) {
  const tokens = noTokens()
  const subagents: Subagents = { threads: new Set(), tokens: noTokens() }
  let messages = 0
  let toolCalls = 0
  for (const cost of costs) {
    if (cost.tokens) addTokens(tokens, cost.tokens)
    if (cost.subagents) {
      for (const thread of cost.subagents.threads) subagents.threads.add(thread)
      addTokens(subagents.tokens, cost.subagents.tokens)
    }
    messages += cost.messages ?? 0
    toolCalls += cost.toolCalls ?? 0
  }
  // With nothing read, a total of zero would claim a measurement that never happened.
  const known = costs.some((cost) => cost.tokens)
  return {
    seconds: costs.reduce((sum, cost) => sum + cost.seconds, 0),
    activeSeconds: known ? costs.reduce((sum, cost) => sum + (cost.activeSeconds ?? 0), 0) : null,
    messages: known ? messages : null,
    toolCalls: known ? toolCalls : null,
    tokens: known ? tokens : null,
    ...(subagents.threads.size ? { subagents } : {}),
  }
}

export function duration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

export { count }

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
  dropped?: { reason: string },
  models?: ReturnType<typeof modelCosts>,
  movedUp?: Move,
  forecasts: readonly string[] = [],
  angles: readonly Value<typeof angleCost>[] = [],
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
    `${duration(cost.activeSeconds ?? cost.seconds)}${cost.sharedTurn ? ' (shared turn)' : ''}`,
    cost.messages === null ? '?' : String(cost.messages),
    cost.toolCalls === null ? '?' : String(cost.toolCalls),
    ...(cost.tokens
      ? [cost.tokens.output, cost.tokens.input, cost.tokens.cacheWrite, cost.tokens.cacheRead].map(
          count,
        )
      : ['?', '?', '?', '?']),
  ]
  const total = costTotal(costs)
  const rows = [
    header,
    ...costs.map((cost) => row(stepName(cost), cost)),
    // Named for what it adds up, so it is not read as the cost of the whole session (#142).
    row('Steps', total),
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
      found.set(id, [...(found.get(id) ?? []), stepName(cost)])
    }
  const notes = [
    ...[...found].map(
      ([id, names]) =>
        `${listed(names)}: read from session ${id}, found by repository and time because no session was recorded with ${names.length === 1 ? 'it' : 'them'}. Each step's span comes from its recorded events either way.`,
    ),
    ...costs.flatMap((cost) =>
      cost.reason
        ? [
            `${stepName(cost)}: ${cost.tokens ? 'partly ' : ''}unknown, ${cost.reason}. ${cost.tokens ? 'That part of its time' : 'Its time'} is from its first to its last event.`,
          ]
        : [],
    ),
  ]
  const subagents = total.subagents
  return [
    `Cost of ${slug}, from the client's session files:`,
    '',
    ...lines,
    ...(subagents
      ? [
          `Subagents: ${subagents.threads.size} ${subagents.threads.size === 1 ? 'thread' : 'threads'}, ${count(subagents.tokens.output)} output and ${count(subagents.tokens.input)} input tokens of the totals above.`,
        ]
      : []),
    ...angleCostLines(angles, duration),
    ...(models?.length ? [modelLine(models)] : []),
    ...guideLines(costs),
    ...(movedUp ? [movedLine(movedUp)] : []),
    ...forecasts,
    ...(dropped ? [`Dropped: ${dropped.reason}`] : []),
    ...(between.turns || between.outputTokens
      ? [
          `Between steps, in no row: ${between.turns === 1 ? '1 turn' : `${between.turns} turns`}, ${count(between.outputTokens)} output tokens.`,
        ]
      : []),
    ...(notes.length ? ['', ...notes] : []),
    ...(costs.some((cost) => cost.reason) ? ['The Steps row leaves out what is unknown.'] : []),
    "Time is the client's working time, excluding pauses between the person's messages.",
  ].join('\n')
}

/** Only when somebody chose one, because every step reads the standard guide otherwise. */
function guideLines(costs: readonly StepCost[]): string[] {
  const read = costs.filter(({ guides }) => guides)
  return read.some(({ guides }) => guides?.some((name) => name !== STANDARD))
    ? [
        `Guides: ${read.map((cost) => `${stepName(cost)} ${cost.guides?.join(', then ')}`).join('; ')}.`,
      ]
    : []
}

/** What each step read, which is recorded after its start and before the start of the next one. */
function withGuides(costs: readonly StepCost[], steps: readonly Step[], run: RunState): StepCost[] {
  const of: Partial<Record<Step['kind'], string>> = { revision: 'plan', 'follow-up': 'build' }
  return costs.map((cost, index) => {
    const { kind, first = '' } = steps[index] ?? {}
    const end = steps[index + 1]?.first
    const names = (run.guides ?? []).flatMap(({ at, step, name }) =>
      kind && step === (of[kind] ?? kind) && at >= first && (!end || at < end) ? [name] : [],
    )
    return names.length ? { ...cost, guides: [...new Set(names)] } : cost
  })
}

const stepName = ({ step, number }: StepCost) => (number === undefined ? step : `${step} ${number}`)

export function costReport(
  run: RunState,
  context: AdapterContext,
  all: Map<string, Step[]>,
  reviews: readonly ReviewSession[] = [],
) {
  const steps = all.get(run.id) ?? []
  const others = [...all].flatMap(([id, found]) =>
    id === run.id
      ? []
      : found.flatMap((step, index) =>
          step.events.map((event) => ({
            at: Date.parse(event.at),
            session: event.session?.id ?? null,
            step: `${id}:${index}`,
          })),
        ),
  )
  const turns = run.headless?.turns ?? []
  const models = modelCosts(
    [
      ...turns,
      ...reviewTurns(
        reviews.filter(
          ({ target, plan, run: owner }) =>
            plan?.run === run.id ||
            (target === `run:${run.slug}` && (owner === undefined || owner === run.id)),
        ),
        turns,
      ),
    ],
    run.research?.checkCosts,
    readerTurns(run.research?.angles),
    run.cases,
    run.reserveCosts,
  )
  const angles = angleCosts(run.research?.angles)
  // Reading a session can take longer than everything else, and the parts of a span share theirs.
  const spans = new Map(steps.map(({ span }) => [span, locate(span, run.repo, context)]))
  const { costs: measured, between } = costSteps(
    steps,
    steps.map(({ span }) => spans.get(span) as Located),
    others,
  )
  const costs = withGuides(measured, steps, run)
  return {
    run: run.id,
    slug: run.slug,
    steps: costs,
    total: costTotal(costs),
    ...(models.length ? { models } : {}),
    ...(angles.length ? { angles } : {}),
    ...(run.headless?.movedUp ? { movedUp: run.headless.movedUp } : {}),
    between,
    ...(run.dropReason === undefined ? {} : { dropped: { reason: run.dropReason } }),
  }
}

/**
 * The output tokens the step `pending` belongs to has spent, as wl cost would report them once it
 * is recorded: research and planning check their budget before they record the check (#254, #266).
 * The step, not the run, because a plan approved again after its build must not count the build.
 * Null, with the reason, when the client's records cannot be read.
 */
export function spentSoFar(
  store: string,
  run: RunState,
  context: AdapterContext,
  pending: RunEvent,
): { spent: number | null; reason: string | null; cost?: Value<typeof stepCost> } {
  const runs = listRuns(store, { repo: run.repo })
  const steps = new Map(runs.map((other) => [other.id, runSteps(readRun(store, other.id))]))
  steps.set(run.id, runSteps([...readRun(store, run.id), pending]))
  const rows = costRows(costReport(run, context, steps).steps)
  const step = rows.at(-1)
  // A plan changed in the middle of a build leaves two parts, and one alone would look cheap.
  const whole = rows.filter((row) => row.step === step?.step).length === 1
  const cost = context.env[HEADLESS] || !whole ? null : wholeCost(step)
  return {
    spent: step?.tokens?.output ?? null,
    reason: step?.tokens ? null : (step?.reason ?? null),
    ...(cost ? { cost } : {}),
  }
}

/**
 * A step to compare others with (#512), or null when a part of it is unknown or it had two models. An
 * unattended turn is measured by its own record instead.
 */
function wholeCost(step: StepCost | undefined): Value<typeof stepCost> | null {
  const [session] = step?.sessions ?? []
  const [model, another] = step?.models ?? []
  if (
    !step?.tokens?.output ||
    step.activeSeconds === null ||
    step.reason ||
    !session ||
    !model ||
    another
  )
    return null
  return {
    client: session.client,
    model,
    seconds: Math.max(1, Math.round(step.activeSeconds)),
    tokens: step.tokens.output,
  }
}

/** What a first build cost in the session that made it. Nothing here can stop its commit. */
export function buildCost(
  store: string,
  run: RunState,
  env: NodeJS.ProcessEnv,
  pending: RunEvent,
): { cost?: Value<typeof stepCost> } {
  if (run.commit || env[HEADLESS] || !detectSession(env) || run.headless) return {}
  try {
    const context = { home: env.HOME || homedir(), env, root: run.repo }
    const { cost } = spentSoFar(store, run, context, pending)
    return cost ? { cost } : {}
  } catch {
    return {}
  }
}

function costPayload<T extends { subagents?: Subagents }>({ subagents, ...cost }: T) {
  return {
    ...cost,
    ...(subagents
      ? { subagents: { threads: subagents.threads.size, tokens: subagents.tokens } }
      : {}),
  }
}

function reportPayload(report: ReturnType<typeof costReport>) {
  return {
    ...report,
    steps: costRows(report.steps).map(costPayload),
    total: costPayload(report.total),
  }
}

export const costCommand: Command = {
  summary: 'Report what each step of a run cost, from the client session files',
  usage: [USAGE, BY_USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { json: { type: 'boolean' }, by: { type: 'string' } },
      USAGE,
      true,
    )
    if (
      values.by !== undefined &&
      (!['difficulty', 'angle'].includes(values.by) || positionals.length)
    )
      throw usageError(
        'Builds are compared by difficulty and reviews by angle, over every run.',
        BY_USAGE,
      )
    if (positionals.length > 1) throw usageError('Name at most one run.', USAGE)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const selected = positionals[0]
      ? loadRun(io, positionals[0], USAGE, {
          allowDropped: true,
          allowProblem: true,
          allowOutside: true,
        }).run
      : null
    const context: AdapterContext = { home: io.env.HOME || homedir(), env: io.env, root }
    if (values.by === 'angle') {
      const angles = angleRows(readReviews(store, root))
      if (values.json) printJson(io, 'wholeloop/cost-angles@1', { angles, enough: ENOUGH })
      else io.out(angleRowLines(angles, duration).join('\n'))
      return EXIT.ok
    }
    const runs = listRuns(store, { repo: root })
    if (values.by) {
      const recorded = runs.map((run) => ({ run, events: readRun(store, run.id) }))
      const builds = difficultyRows(recorded)
      const inSessions = sessionBuilds(recorded)
      if (values.json)
        printJson(io, 'wholeloop/cost-difficulty@1', { builds, enough: ENOUGH, inSessions })
      else io.out(difficultyLines(builds, inSessions, duration).join('\n'))
      return EXIT.ok
    }
    const steps = new Map(runs.map((run) => [run.id, runSteps(readRun(store, run.id))]))
    const reviews = readReviews(store, root)
    if (selected) {
      const report = costReport(selected, context, steps, reviews)
      const forecasts = forecastResults(readRun(store, selected.id))
      if (values.json)
        printJson(io, 'wholeloop/cost@1', {
          ...reportPayload(report),
          ...(forecasts.length ? { forecasts } : {}),
        })
      else
        io.out(
          formatCost(
            report.slug,
            costRows(report.steps),
            report.between,
            report.dropped,
            report.models,
            report.movedUp,
            forecastLines(forecasts, duration, count),
            report.angles,
          ),
        )
    } else {
      const reports = runs.map((run) => costReport(run, context, steps, reviews))
      const total = costTotal(reports.flatMap((report) => report.steps))
      const turns = runs.flatMap(({ headless }) => headless?.turns ?? [])
      const models = modelCosts(
        [...turns, ...reviewTurns(reviews, turns)],
        runs.flatMap(({ research }) => research?.checkCosts ?? []),
        runs.flatMap(({ research }) => readerTurns(research?.angles)),
        runs.flatMap(({ cases }) => cases ?? []),
      )
      if (values.json)
        printJson(io, 'wholeloop/cost@1', {
          runs: reports.map(reportPayload),
          total: costPayload(total),
          ...(models.length ? { models } : {}),
        })
      else
        io.out(
          [
            ...reports.map(({ slug, total, dropped, steps }) => {
              const reason = steps
                .flatMap((step) => step.sessions)
                .map(missingSessionAdapter)
                .find(Boolean)
              return `${slug}${dropped ? ' (dropped)' : ''}: ${total.tokens ? count(total.tokens.output) : '?'} output tokens${reason ? ` (${reason})` : ''}`
            }),
            `Total: ${total.tokens ? count(total.tokens.output) : '?'} output tokens`,
            ...(models.length ? [modelLine(models)] : []),
          ].join('\n'),
        )
    }
    return EXIT.ok
  },
}
