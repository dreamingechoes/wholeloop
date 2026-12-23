// Keep zero, missing data and incompatible comparisons distinct throughout measurement (#305).
export interface MetricValue {
  value: number
  unit?: string
}
export interface Target extends MetricValue {
  // over: strictly more than the limit, the trigger form a rollback rule uses.
  direction: 'at most' | 'at least' | 'down' | 'up' | 'over'
}

export function metricValue(line: string): MetricValue | null {
  const parsed =
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(?:\s*([%a-z][a-z0-9%/ ._-]*))?$/i.exec(
      line.trim(),
    )
  const value = Number(parsed?.[1])
  const unit = parsed?.[2]
  return Number.isFinite(value) ? { value, ...(unit ? { unit } : {}) } : null
}

export function parseTarget(text: string): Target | null {
  const relative = baselineLimit(text)
  if (relative) return relative
  const match = /^(at most|at least|down|up)\s+(.+)$/i.exec(text.trim())
  if (!match?.[1] || !match[2]) return null
  const amount = metricValue(match[2])
  if (!amount) return null
  const direction = match[1].toLowerCase() as Target['direction']
  if ((direction === 'down' || direction === 'up') && (amount.unit !== '%' || amount.value < 0))
    return null
  return { ...amount, direction }
}

type MaybeValue = { value: number | null; unit?: string }

export const amountText = ({ value, unit }: MaybeValue) =>
  value === null ? 'unavailable' : `${value}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`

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

// A cap relative to baseline is different from a target that requires growth.
export function baselineLimit(text: string): Target | null {
  const over = /^(?:over|above) baseline\s*\(?\+(\d+(?:\.\d+)?)%\)?$/i.exec(text.trim())
  if (over?.[1]) return { direction: 'over', value: Number(over[1]), unit: '%' }
  const match =
    /^(at most|at least) (?:baseline\s*(?:\(([+-]\d+(?:\.\d+)?)%\)|([+-]\d+(?:\.\d+)?)%)|([+-]\d+(?:\.\d+)?)% (?:over baseline|relative))$/i.exec(
      text.trim(),
    )
  const amount = match?.[2] ?? match?.[3] ?? match?.[4]
  if (!match?.[1] || !amount) return null
  return {
    direction: match[1].toLowerCase() as 'at most' | 'at least',
    value: Number(amount),
    unit: '%',
  }
}
