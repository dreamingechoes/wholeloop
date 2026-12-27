// The board of a launch, built from the approved plan and what is recorded. It runs no channel and
// asks no model, so it can neither cost a turn nor change a number that somebody approved.
import type { board, boardContent } from '../contracts/board.js'
import type { Value } from '../contracts/schema.js'
import { sha256 } from '../install/files.js'
import { checkpointPlan } from '../learn/checkpoints.js'
import type { MetricScope } from '../metrics/plan.js'
import { knownMetrics } from '../metrics/read.js'
import { targetLine } from '../metrics/value.js'
import { ownerOf } from '../plan/initiative.js'
import { baselineProvenance, type Measurement, type Rollout } from '../plan/prd-fields.js'
import { parseSpec } from '../plan/spec.js'
import { derivedExit } from '../rollout/criteria.js'
import { stepNumbers } from '../rollout/state.js'
import { unwrap } from '../shared/text.js'
import type { MetricBaseline } from '../state/events.js'
import type { RunState } from '../state/run-state.js'

export type Board = Value<typeof board>
export type BoardContent = Value<typeof boardContent>
type Known = ReturnType<typeof knownMetrics>[number]

function baselineOf(baseline: MetricBaseline | null): Board['metrics'][number]['baseline'] {
  const text = baseline?.provenance ?? ''
  const label = baselineProvenance(text)
  if (baseline?.value == null)
    return {
      value: null,
      label:
        label === 'none by construction' || label === 'not instrumented' || label === 'unverified'
          ? label
          : 'unavailable',
    }
  const on = /\b(?:measured|declared) (\d{4}-\d{2}-\d{2})/i.exec(text)?.[1]
  return {
    value: baseline.value,
    ...(baseline.unit ? { unit: baseline.unit } : {}),
    label: /^declared\b/i.test(text)
      ? 'declared'
      : label === 'inherited'
        ? 'inherited'
        : label === 'declared'
          ? 'declared'
          : 'measured',
    ...(on ? { on } : {}),
  }
}

function metricOf(row: Measurement, known: Known | undefined): Board['metrics'][number] {
  const line = targetLine(row.target, known?.baseline ?? null)
  const { channel, source, point } = known?.binding ?? {
    channel: 'person',
    source: row.source,
    point: row.source,
  }
  const reading = known?.reading
  return {
    metric: row.metric,
    kind: row.kind,
    baseline: baselineOf(known?.baseline ?? null),
    target: {
      text: row.target,
      value: line?.value ?? null,
      ...(line?.unit ? { unit: line.unit } : {}),
      ...(line ? { limit: line.limit } : {}),
    },
    window: row.window,
    closingRule: row.closingRule,
    source: point,
    ...(channel === 'person'
      ? {
          reader: source === point || /^(?:the )?person$/i.test(source) ? 'a person' : source,
          ...(reading?.value != null
            ? {
                reading: {
                  value: reading.value,
                  ...(reading.unit ? { unit: reading.unit } : {}),
                  on: reading.at.slice(0, 10),
                },
              }
            : {}),
        }
      : {}),
  }
}

/** What has to be true before the next step, in the words of the plan. */
function entryOf({ steps }: Rollout, index: number): string | undefined {
  const step = steps[index]
  const earlier = step && derivedExit(step.entry)?.[1]
  const text = earlier
    ? (steps.find(({ exposure }) => exposure === Number(earlier))?.exit ?? '')
    : (step?.entry ?? '')
  // The board says what is expected. The check that proves it can name a command.
  const condition = text.replace(/\s+—\s+checked by .*$/i, '').trim()
  return /^(?:always|none)?$/i.test(condition) ? undefined : condition
}

/** Null when the approved plan measures nothing, and then nobody has to hear about boards. */
export function boardOf(scope: MetricScope) {
  const { store, run } = scope
  // Each scope of an initiative has its own, and the whole has none.
  if (run.scopes || (!run.specHash && !run.scopeOf && !run.outside?.hash)) return null
  const { days, plan, text } = checkpointPlan(store, run)
  if (!plan.metrics.length) return null
  const spec = parseSpec(text)
  const known = new Map(knownMetrics(scope).map((metric) => [metric.metric, metric]))
  const metrics = plan.metrics.map((row) => metricOf(row, known.get(row.metric)))
  const applied = run.rollout?.steps ?? []
  const marks = applied.map(({ at, exposure, decision }) => ({
    on: at.slice(0, 10),
    exposure: exposure.percent ?? 0,
    decision,
  }))
  const { rollout } = plan
  const upcoming = rollout && stepNumbers(rollout, applied.at(-1)?.exposure.percent ?? 0).next
  const step = upcoming ? rollout.steps[upcoming - 1] : undefined
  const when = rollout && upcoming ? entryOf(rollout, upcoming - 1) : undefined
  const board: Board = {
    title: spec.title || run.slug,
    goal: unwrap(spec.sections.get('Goal') ?? '').trim(),
    metrics,
    ...(rollout ? { flag: rollout.flag } : {}),
    marks,
    ...(step ? { next: { exposure: step.exposure, ...(when ? { when } : {}) } } : {}),
    decisions: { days, after: rollout ? 'full exposure' : 'the merge' },
  }
  const digest = (value: unknown) => sha256(JSON.stringify(value))
  const content: BoardContent = {
    plan: digest([board.title, board.goal, plan.metrics, rollout, board.decisions]),
    baselines: digest(metrics.map(({ metric, baseline }) => [metric, baseline])),
    steps: digest(marks),
  }
  return { board, content }
}

/** The board that covers a piece of work. A launch in several slices is followed in one place. */
export function boardFor(scope: MetricScope, runs: readonly RunState[]) {
  const { run } = scope
  const owner = ownerOf(run, runs)
  for (const candidate of owner ? [owner, run] : [run]) {
    const found = boardOf({ ...scope, run: candidate })
    if (found) return { ...found, run: candidate }
  }
  return null
}
