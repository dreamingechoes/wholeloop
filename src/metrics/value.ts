// Keep zero, missing data and incompatible comparisons distinct throughout measurement (#305).
export interface MetricValue {
  value: number
  unit?: string
}
interface Target extends MetricValue {
  // over: strictly more than the limit, the trigger form a rollback rule uses.
  direction: 'at most' | 'at least' | 'down' | 'up' | 'over'
}

/** A number with its unit from a text, or null. A text with anything else is not a number. */
export function metricValue(line: string): MetricValue | null {
  const parsed =
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(?:\s*([%a-z][a-z0-9%/ ._-]*))?$/i.exec(
      line.trim(),
    )
  const value = Number(parsed?.[1])
  const unit = parsed?.[2]
  return Number.isFinite(value) ? { value, ...(unit ? { unit } : {}) } : null
}

// "at least +20% relative at full exposure" also says when to read it. The rollout and its checkpoints
// decide that, and taken as part of the unit it would leave the target without a result for ever.
const MOMENT =
  /[\s,;(]+(?:at|by|on|from|after|within|during)\s+(?:[\w%+ ]*\bexposure|(?:the )?D\+\d+)\b.*$/i
const amountOnly = (text: string) => text.trim().replace(MOMENT, '')

/** A target that can be compared, or null when it is in words that are not known. */
export function parseTarget(text: string): Target | null {
  const relative = baselineLimit(text)
  if (relative) return relative
  const match = /^(at most|at least|down|up)\s+(.+)$/i.exec(amountOnly(text))
  if (!match?.[1] || !match[2]) return null
  const amount = metricValue(match[2])
  // A comparison in words that are not known, and not a unit that a reading could have.
  if (!amount || /^%.*\b(?:relative|baseline)\b/i.test(amount.unit ?? '')) return null
  const direction = match[1].toLowerCase() as Target['direction']
  if ((direction === 'down' || direction === 'up') && (amount.unit !== '%' || amount.value < 0))
    return null
  return { ...amount, direction }
}

type MaybeValue = { value: number | null; unit?: string }

/** A number with its unit, or that there is none. */
export const amountText = ({ value, unit }: MaybeValue) =>
  value === null ? 'unavailable' : `${value}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`

/**
 * How much a number changed, in percent, or null when it cannot be said: another unit, no number or
 * a start at zero.
 */
export function relativeChange(current: MaybeValue, baseline: MaybeValue | null) {
  if (
    current.value === null ||
    !baseline ||
    baseline.value === null ||
    baseline.value === 0 ||
    current.unit !== baseline.unit
  )
    return null
  const change = ((current.value - baseline.value) / Math.abs(baseline.value)) * 100
  return Number.isFinite(change) ? change : null
}

/** Whether a number reaches its target, or null when nobody can tell. Null is not a no. */
export function meetsTarget(current: MaybeValue, baseline: MaybeValue | null, targetText: string) {
  const target = parseTarget(targetText)
  if (!target || current.value === null) return null
  if (baselineLimit(targetText)) {
    const change = relativeChange(current, baseline)
    return change === null
      ? null
      : target.direction === 'at most'
        ? Number(change.toPrecision(14)) <= target.value
        : target.direction === 'over'
          ? Number(change.toPrecision(14)) > target.value
          : Number(change.toPrecision(14)) >= target.value
  }
  if (target.direction === 'at most' || target.direction === 'at least') {
    if (target.unit && target.unit !== current.unit) return null
    return target.direction === 'at most'
      ? current.value <= target.value
      : current.value >= target.value
  }
  const change = relativeChange(current, baseline)
  if (change === null) return null
  const precise = Number(change.toPrecision(14))
  return target.direction === 'down' ? precise <= -target.value : precise >= target.value
}

/** Whether a target needs the baseline to say a number. */
export const isRelative = (text: string) =>
  /^(?:up|down)\s/i.test(text.trim()) || baselineLimit(text) !== null

export const TARGET_FORMS =
  'at least 30%, at most 5%, up 20%, down 20%, at least +20% relative or at most baseline +5%'

const inUnit = (unit: string | undefined) => (unit ? `is in ${unit}` : 'has no unit')

/** Why a reading that has a number was not compared with its target, and what would change that. */
export function uncompared({
  value,
  unit,
  baseline,
  target,
  met,
}: MaybeValue & { baseline: MaybeValue | null; target: string; met: boolean | null }) {
  if (!target || value === null || met !== null) return null
  const parsed = parseTarget(target)
  if (!parsed) return `wl cannot read the target "${target}". It reads ${TARGET_FORMS}.`
  const relative = isRelative(target)
  const other = relative ? baseline : parsed
  if (!other || other.value === null || other.unit === unit) return null
  // The number is not converted, and a missing unit is not filled in: 30 for 30% would look right.
  const wanted = !other.unit
    ? `Record the number without a unit.`
    : unit
      ? `Record it in ${other.unit}.`
      : `Record it as "${amountText({ value, unit: other.unit })}".`
  return `${value} ${inUnit(unit)}, and the ${relative ? 'baseline' : 'target'} ${inUnit(other.unit)}. ${wanted}`
}

/** Where the line of a target goes. A relative target has no place until its baseline has a number. */
export function targetLine(
  text: string,
  baseline: MaybeValue | null,
): (MaybeValue & { limit: 'at least' | 'at most' }) | null {
  const target = parseTarget(text)
  if (!target) return null
  const { direction, value, unit } = target
  const limit = direction === 'up' || direction === 'at least' ? 'at least' : 'at most'
  if (!isRelative(text)) return { limit, value, ...(unit ? { unit } : {}) }
  if (baseline?.value == null) return { limit, value: null }
  const change = (Math.abs(baseline.value) * (direction === 'down' ? -value : value)) / 100
  return {
    limit,
    // Enough digits to keep the number, and too few for the noise of the multiplication.
    value: Number((baseline.value + change).toPrecision(12)),
    ...(baseline.unit ? { unit: baseline.unit } : {}),
  }
}

/**
 * A target that is a margin over what there was, or null. "At least 5% over" is not "5% more": the
 * first one is a limit, and the second asks for growth.
 */
export function baselineLimit(text: string): Target | null {
  const amounts = amountOnly(text)
  const over = /^(?:over|above) baseline\s*\(?\+(\d+(?:\.\d+)?)%\)?$/i.exec(amounts)
  if (over?.[1]) return { direction: 'over', value: Number(over[1]), unit: '%' }
  const match =
    /^(at most|at least) (?:baseline\s*(?:\(([+-]\d+(?:\.\d+)?)%\)|([+-]\d+(?:\.\d+)?)%)|([+-]\d+(?:\.\d+)?)% (?:over baseline|relative))$/i.exec(
      amounts,
    )
  const amount = match?.[2] ?? match?.[3] ?? match?.[4]
  if (!match?.[1] || !amount) return null
  return {
    direction: match[1].toLowerCase() as 'at most' | 'at least',
    value: Number(amount),
    unit: '%',
  }
}
