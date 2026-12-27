// The same metric readers and target comparison serve rollout criteria and guardrails (#324).
import { metricName } from '../metrics/plan.js'
import { baselineLimit, meetsTarget, relativeChange } from '../metrics/value.js'
import { parseSuccessCriterion, type SuccessCheck } from '../plan/criteria.js'
import type { Measurement, Rollout } from '../plan/prd-fields.js'
import { derivedExit } from '../plan/rollout-steps.js'
import type { MetricReport, PersonCheck } from '../state/events.js'
import type { RolloutState } from './state.js'

type Criterion = RolloutState['criteria'][number]

function comparison(report: MetricReport, target: string) {
  const format = (value: number, unit?: string) =>
    `${value.toLocaleString('en-US', { maximumFractionDigits: 12 })}${unit === '%' ? '%' : unit ? ' ' + unit : ''}`
  if (report.value === null) return undefined
  const limit = baselineLimit(target)
  const change = relativeChange(report, report.baseline)
  if (limit && change !== null && report.baseline?.value != null)
    return `${format(report.value, report.unit)}, ${change >= 0 ? '+' : ''}${change.toFixed(1)}% over ${format(report.baseline.value, report.baseline.unit)}, limit ${limit.value >= 0 ? '+' : ''}${limit.value}% (${report.baseline.provenance})`
  return `${report.value}${report.unit ? ' ' + report.unit : ''}`
}

/**
 * The parts of a criterion with what checks each one. Words inside a name or a command never
 * separate them.
 */
export function rolloutRules(text: string, measurements: Measurement[] = []) {
  const parts: { text: string; check: SuccessCheck; group: number }[] = []
  const tokens =
    /"[^"]*"|`[^`]*`|,?\s+(and|or)\s+(?=(?:checked by |by )?(?:metric\s|(?:the )?person\b)|[\w-]+\s+(?:at most|at least|up|down)\b)/gi
  let group = 0
  let offset = 0
  const add = (part: string) => {
    const trimmed = part.trim()
    const normalized = trimmed
      .replace(/^(?:checked by |by )/i, '')
      .replace(/^person\b/i, 'the person')
    const named = /^(\S+)\s+((?:at most|at least|up|down)\s+.+)$/i.exec(normalized)
    const name = named?.[1]
    const known =
      name && (measurements.some(({ metric }) => metric === name) || name.startsWith('metric.'))
    const explicit = known ? `metric "${name}" ${named?.[2]}` : normalized
    const parsed =
      parseSuccessCriterion(trimmed) ?? parseSuccessCriterion(`Criteria — checked by ${explicit}`)
    for (const check of parsed?.checks ?? [{ kind: 'person' as const, detail: trimmed }])
      parts.push({ text: trimmed, check, group })
  }
  for (const match of text.matchAll(tokens)) {
    if (!match[1]) continue
    add(text.slice(offset, match.index))
    if (match[1].toLowerCase() === 'or') group++
    offset = match.index + match[0].length
  }
  add(text.slice(offset))
  return parts
}

/** Each criterion of the step with whether it holds. Null means that nobody knows it. */
export function criteriaFor(
  plan: Rollout,
  step: number | null,
  next: number | null,
  metrics: MetricReport[],
  measurements: Measurement[],
  confirmations: readonly PersonCheck[] = [],
  recorded: RolloutState['steps'] = [],
): Criterion[] {
  const rules: { kind: Criterion['kind']; text: string; percent?: number }[] = []
  const current = step === null ? null : plan.steps[step - 1]
  const upcoming = next === null ? null : plan.steps[next - 1]
  if (upcoming) rules.push({ kind: 'entry', text: upcoming.entry, percent: upcoming.exposure })
  if (current)
    for (const kind of ['exit', 'rollback'] as const)
      rules.push({ kind, text: current[kind], percent: current.exposure })
  for (const { metric, target, kind } of measurements)
    if (kind === 'guardrail')
      rules.push({ kind: 'guardrail', text: `metric "${metric}" ${target}` })
  const criteria = rules.flatMap(({ kind, text, percent }): Criterion[] => {
    if (kind === 'entry' && derivedExit(text)) return []
    if (/^(?:always|none|n\/a)(?:\s*—.*)?$/i.test(text))
      return [
        {
          kind,
          text,
          met: kind !== 'rollback' || /^always(?:\s|$)/i.test(text),
          evidence: 'declared by the person',
        },
      ]
    const key = `${percent}% ${kind}: ${text}`
    const checked = confirmations.find((item) => item.criterion === key)
    const evaluated = rolloutRules(text, measurements).map(({ text: part, check, group }) => {
      if (check.kind !== 'metric')
        return {
          group,
          item: {
            kind,
            text: part,
            met: checked?.met ?? null,
            evidence: checked ? ('declared by the person' as const) : ('unavailable' as const),
            ...(checked ? { note: checked.note } : { confirm: key }),
          },
        }
      const report = metrics.find(({ metric }) => metric === metricName(check.name))
      return {
        group,
        item: {
          kind,
          text: part,
          met: report ? meetsTarget(report, report.baseline, check.target) : null,
          evidence: report?.evidence ?? 'unavailable',
          ...(report?.value != null ? { value: comparison(report, check.target) } : {}),
          ...(report?.state === 'waiting' && report.channel === 'person'
            ? { reading: report.metric }
            : {}),
        },
      }
    })
    const groups = [...new Set(evaluated.map(({ group }) => group))].map((group) =>
      evaluated.filter((part) => part.group === group).map(({ item }) => item.met),
    )
    const result = groups.some((group) => group.every((met) => met === true))
      ? true
      : groups.every((group) => group.some((met) => met === false))
        ? false
        : null
    const crossed =
      (kind === 'rollback' && result === true) || (kind === 'guardrail' && result === false)
    return evaluated.map(({ item, group }) => ({
      ...item,
      ...(crossed && (kind === 'rollback' || item.met === false) ? { crossed: true as const } : {}),
      blocking:
        kind === 'rollback'
          ? result !== false &&
            !evaluated.some((part) => part.group === group && part.item.met === false)
          : result !== true && item.met !== true,
    }))
  })
  const derived = upcoming && derivedExit(upcoming.entry)
  if (derived) {
    const percent = Number(derived[1])
    const completed = [...recorded].reverse().find((item) => item.exposure.percent === percent)
    const exits = criteria.filter(({ kind }) => kind === 'exit')
    const met =
      completed &&
      (current?.exposure === percent
        ? exits.length > 0 && preventsWidening(exits).length === 0
        : completed.exitMet === true)
    criteria.unshift({
      kind: 'entry',
      text: upcoming.entry,
      met: met ? true : null,
      evidence: met ? 'observed' : 'unavailable',
    })
  }
  return criteria
}

/** What keeps the change from reaching more people. What is not known counts as a no. */
export function preventsWidening(criteria: Criterion[]): Criterion[] {
  return criteria.filter(
    ({ kind, met, blocking }) => blocking ?? (kind === 'rollback' ? met !== false : met !== true),
  )
}
