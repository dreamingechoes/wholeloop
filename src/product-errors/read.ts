// Ask the error tracker which errors are new since a change reached people (#503). A tracker that
// fails is said and recorded, and never stops a decision.
import type { errorReading, errorReport, knownError } from '../contracts/product-errors.js'
import type { Value } from '../contracts/schema.js'
import {
  type Binding,
  type ClientToolBinding,
  isToolBinding,
  resolveBindings,
} from '../integrations/bindings.js'
import { observedToolCall, ToolCallProblem, toolKey } from '../integrations/read-tool.js'
import { filledArguments, selectedToolResult } from '../integrations/tool-value.js'
import type { MetricScope } from '../metrics/plan.js'
import type { Observation } from '../person/decision-state.js'
import type { Reply } from '../person/heard.js'
import { runCommand } from '../shared/process.js'
import type { RunEvent } from '../state/events.js'
import { appendEvent, readRun } from '../state/store.js'
import { filesAt, type ProductError, parseErrors } from './parse.js'
import { reached } from './reach.js'

type ErrorReading = Value<typeof errorReading>
type KnownError = Value<typeof knownError>
export type ErrorReport = Value<typeof errorReport>
export interface ErrorView {
  report: ErrorReport
  /** The ones that no earlier reading had, so nobody was shown them. */
  unseen: ProductError[]
}
export interface ErrorOptions {
  env: NodeJS.ProcessEnv
  /** The step or the checkpoint that the reading is for, which says where its cost belongs. */
  period?: string
  /** A decision needs a reading made after the answer of the person. */
  decision?: { reply?: Reply }
}

const TIMEOUT_MS = 120_000
/** Each reading of a tool costs a call of the client, so one of a moment ago is shown again. */
const RECENT_MS = 5 * 60_000
/** What a person is shown, and what a record keeps for the errors that come next. */
const SHOWN = 10
const KEPT = 50

/** Nothing to read without a place, and a broken configuration has a report of its own. */
export function errorBinding({ root, store }: MetricScope): Binding | undefined {
  try {
    return resolveBindings(root, store).find(
      ({ point, channel }) => point === 'errors.read' && channel !== 'none',
    )
  } catch {
    return undefined
  }
}

/** Each time that the tracker was asked, in order. */
export const errorReadings = (history: readonly RunEvent[]) =>
  history.filter((event) => event.type === 'errors.read')

type Answer = Pick<ErrorReading, 'detail' | 'call'> &
  ({ answer: unknown } | { state: 'no answer' | 'not read'; detail: string })

async function askCommand(
  command: string,
  root: string,
  env: NodeJS.ProcessEnv,
  since: string,
  commit: string | null,
): Promise<Answer> {
  const { stdout, timedOut, exitCode } = await runCommand(command, {
    cwd: root,
    captureStdout: true,
    env: {
      ...env,
      WHOLELOOP_ERRORS_FROM: since,
      WHOLELOOP_ERRORS_TO: new Date().toISOString(),
      WHOLELOOP_RELEASE_COMMIT: commit ?? '',
      CI: '1',
      NO_COLOR: '1',
    },
    timeoutMs: TIMEOUT_MS,
  })
  // Its output can hold what the tracker answered, so only the way it ended is repeated.
  if (timedOut) return { state: 'no answer', detail: 'Its command ran out of time.' }
  if (exitCode !== 0) return { state: 'no answer', detail: `Its command exited with ${exitCode}.` }
  return { answer: stdout ?? '' }
}

function askTool(
  scope: MetricScope,
  binding: ClientToolBinding,
  { env }: ErrorOptions,
  history: RunEvent[],
  after: number,
): Answer {
  try {
    const key = toolKey({ ...binding, tool: { ...binding.tool, value: '' } }, scope.run.id)
    const call = observedToolCall(scope, binding, key, env, history, after)
    return call
      ? { answer: selectedToolResult(call.result, binding.tool.value), call: call.call }
      : {
          state: 'no answer',
          detail: `This client does not keep a readable result of ${binding.source}.`,
        }
  } catch (error) {
    if (!(error instanceof ToolCallProblem)) throw error
    return { state: 'no answer', detail: error.message }
  }
}

function readingOf(
  answer: Answer,
  base: Pick<ErrorReading, 'since' | 'channel'>,
  fields: Record<string, string> | undefined,
  env: NodeJS.ProcessEnv,
): ErrorReading {
  const { call, detail } = answer
  const rest = { ...base, ...(call ? { call } : {}), errors: [], others: 0, before: 0, skipped: 0 }
  if ('state' in answer)
    return { ...rest, state: answer.state, evidence: 'unavailable', ...(detail ? { detail } : {}) }
  const parsed = parseErrors(answer.answer, fields, env)
  if (typeof parsed === 'string')
    return { ...rest, state: 'unreadable', evidence: 'observed', detail: parsed }
  const added = parsed.errors.filter(({ firstSeen }) => firstSeen >= base.since)
  return {
    ...rest,
    state: 'read',
    evidence: 'observed',
    errors: added.slice(0, KEPT),
    others: Math.max(0, added.length - KEPT),
    before: parsed.errors.length - added.length,
    skipped: parsed.skipped,
  }
}

/** A reading as it is shown: without what the person marked, and with the files of the change. */
export function reportOf(
  { call: _call, ...reading }: ErrorReading,
  marked: readonly KnownError[],
  files: () => string[],
): ErrorReport {
  const isKnown = ({ id }: ProductError) => marked.some((known) => known.id === id)
  const open = reading.errors.filter((error) => !isKnown(error))
  const touched = open.some(({ location }) => location) ? files() : []
  return {
    ...reading,
    errors: open.slice(0, SHOWN).map((error) => ({
      ...error,
      ...(filesAt(touched, error.location).length ? { touched: true as const } : {}),
    })),
    others: reading.others + Math.max(0, open.length - SHOWN),
    known: marked.filter(({ id }) => reading.errors.some((error) => error.id === id)),
  }
}

/** Null without a tracker, and before the change reaches anybody. */
export async function readErrors(
  scope: MetricScope,
  options: ErrorOptions,
): Promise<ErrorView | null> {
  const { root, store, run } = scope
  const binding = errorBinding(scope)
  if (!binding) return null
  const { since: from, commit, files } = reached(scope)
  if (!from) return null
  const { env, period, decision } = options
  const since = new Date(from).toISOString()
  const history = readRun(store, run.id)
  const earlier = errorReadings(history)
  const latest = earlier.at(-1)
  const answered = Date.parse(decision?.reply?.at ?? '') || 0
  const view = (reading: ErrorReading): ErrorView => ({
    report: reportOf(reading, run.knownErrors ?? [], files),
    unseen: reading.errors.filter(
      ({ id }) => !earlier.some((event) => event.reading.errors.some((error) => error.id === id)),
    ),
  })
  if (binding.channel === 'person')
    return view(
      readingOf(
        { state: 'not read', detail: binding.source },
        { since, channel: 'person' },
        undefined,
        env,
      ),
    )
  let answer: Answer
  let fields: Record<string, string> | undefined
  if (isToolBinding(binding)) {
    if (
      latest?.reading.channel === 'client-tool' &&
      latest.reading.state === 'read' &&
      Date.parse(latest.at) > (answered || Date.now() - RECENT_MS)
    )
      return view(latest.reading)
    fields = binding.tool.fields
    const args = filledArguments(binding.tool.args, { '{since}': since, '{commit}': commit ?? '' })
    answer = askTool(
      scope,
      { ...binding, tool: { ...binding.tool, args } },
      options,
      history,
      answered || Date.parse(latest?.at ?? '') || 0,
    )
  } else answer = await askCommand(binding.source, root, env, since, commit)
  const reading = readingOf(
    answer,
    { since, channel: isToolBinding(binding) ? 'client-tool' : 'command' },
    fields,
    env,
  )
  const shown = view(reading)
  appendEvent(store, run.id, root, { type: 'errors.read', reading, ...(period ? { period } : {}) })
  return shown
}

/** The errors as a part of what the person decided with. How often each one happens is not. */
export const errorObservation = (view: ErrorView | null): Observation =>
  (view?.report.errors ?? []).map(({ id }) => ({ name: `error ${id}`, value: 'new' }))
