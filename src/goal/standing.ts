// How a goal stands and whether it is over (#604). Nothing here reads a file or runs a command, so every
// way of ending can be tested as a table.
import type { goalSummary } from '../contracts/goal.js'
import type { Value } from '../contracts/schema.js'
import { amountText, type MetricValue } from '../metrics/value.js'
import type {
  GoalAmount,
  GoalAttempt,
  GoalEnd,
  GoalNumber,
  GoalReading,
  GoalState,
} from '../state/goals.js'
import { lastNumber } from '../state/goals.js'
import { isPast } from './document.js'

export type GoalSummary = Value<typeof goalSummary>

/** What a goal needs of one attempt. `none` brought no gain, whoever found out. */
export type Attempt = Pick<GoalAttempt, 'slug' | 'at' | 'result'>

/** Two attempts without a gain are enough to doubt the idea behind them. */
export const PATIENCE = 2

/** A number without how it was read. */
export const amountOf = ({ value, unit }: GoalNumber): GoalAmount => ({
  value,
  ...(unit ? { unit } : {}),
})
/** The first number that could not be read, with why. */
export const unread = ({ measure, guardrails }: GoalReading) =>
  [measure, ...guardrails].find(({ state, met }) => state !== 'value' || met === null)

/**
 * Whether the goal is reached and no guardrail is crossed. A number that is not known does not
 * hold.
 */
export const holds = ({ measure, guardrails }: GoalReading) =>
  measure.met === true && guardrails.every(({ met }) => met === true)

/** Why a goal is over, or null while it goes on. */
export function endOf(
  { agreed, readings, since, patience }: GoalState,
  attempts: readonly Attempt[],
  now: number,
  allowed = PATIENCE,
): GoalEnd | null {
  if (!agreed || !since || !patience) return null
  const last = readings.at(-1)
  if (last && holds(last)) return 'met'
  // Even with an attempt that nobody decides about, a goal has to end.
  if (isPast(agreed.terms.until, now)) return 'past its date'
  // Until the last one is over, nobody knows whether it helped.
  if (attempts.some(({ result }) => result === 'open')) return null
  const recent = attempts.filter(({ at }) => at >= patience).map(({ result }) => result)
  const after = recent.slice(recent.lastIndexOf('gain') + 1)
  if (after.filter((result) => result === 'none').length >= allowed) return 'no progress'
  return attempts.filter(({ at }) => at >= since).length >= agreed.terms.attempts
    ? 'no more attempts'
    : null
}

/** The target as a sentence takes it: at most 200, or down 20%. */
export const targetText = (target: string) => target.trim().replace(/[.;]$/, '')

/** How far a goal is. It can be over before anything recorded its end. */
export function summaryOf(
  goal: GoalState,
  attempts: readonly Attempt[] = [],
  now = Date.now(),
  patience = PATIENCE,
): GoalSummary {
  const { agreed, checked, readings, ended, since } = goal
  const terms = agreed?.terms ?? checked?.terms
  const number = lastNumber(goal) ?? (agreed ? undefined : checked?.reading)
  const first = readings[0]
  // Nobody was there on the day that it ended, so it is said before anything records it.
  const over = agreed && !ended ? endOf(goal, attempts, now, patience) : null
  return {
    ...{ run: goal.id, slug: goal.slug, goal: goal.goal },
    state: goal.phase === 'open' && over ? 'ended' : goal.phase,
    ...(terms
      ? {
          ...{ metric: terms.measure.metric, target: targetText(terms.measure.target) },
          ...{ read: terms.read, until: terms.until },
          attempts: {
            used: attempts.filter(({ at }) => since !== null && at >= since).length,
            limit: terms.attempts,
          },
        }
      : {}),
    ...(number ? { number: amountOf(number.measure) } : {}),
    ...(first && first !== number ? { from: amountOf(first.measure) } : {}),
    ...(ended || over ? { ended: ended?.reason ?? (over as GoalEnd) } : {}),
    ...(ended?.note ? { note: ended.note } : {}),
    ...(ended?.reason === 'met' && number && !holds(number) ? { spoiled: true as const } : {}),
  }
}

/** The same unit is written once: 318 KB, from 412. */
const fromText = (from: GoalAmount, now: GoalAmount | undefined) =>
  from.unit === now?.unit && from.unit !== '%' ? String(from.value) : amountText(from)

/** 412 → 318 KB, or as much of it as is known. */
export function pairText(before: GoalAmount | undefined, after: GoalAmount | undefined): string {
  if (!before || before.value === null)
    return after && after.value !== null ? amountText(after) : ''
  return after && after.value !== null
    ? `${fromText(before, after)} → ${amountText(after)}`
    : amountText(before)
}

const ENDS: Record<GoalEnd, string> = {
  met: 'Met',
  'no more attempts': 'Ended with no more attempts',
  'past its date': 'Ended past its date',
  'no progress': 'Ended with no progress',
  done: 'Ended by the person',
  dropped: 'Dropped by the person',
}

/** Where it is, in one line that wl status, wl next and wl goal share. */
export function standingText(summary: GoalSummary): string {
  const { metric, target, number, from, attempts, until, ended, note, spoiled } = summary
  if (!metric || !attempts) return summary.goal
  const now = `${metric}: ${number ? amountText(number) : 'not read yet'}${from ? `, from ${fromText(from, number)}` : ''}`
  if (ended)
    return `${spoiled ? 'Met, and a later change took it back' : ENDS[ended]}${note ? ` (${note})` : ''}. ${now}. The goal was ${target}. ${attempts.used} of ${attempts.limit} attempts.`
  return `${now}. The goal is ${target}. ${attempts.used} of ${attempts.limit} attempts, until ${until}.`
}

/** What a check says of one number that was read. */
export function numberLine(number: GoalNumber, role: 'measure' | 'guardrail'): string {
  const { metric, state, readings = [], evidence, detail } = number
  const target =
    role === 'measure'
      ? `The goal is ${targetText(number.target)}.`
      : `it has to stay ${targetText(number.target)}.`
  const value = amountText(number as MetricValue)
  const times =
    readings.length > 1 && role === 'measure'
      ? `, read ${readings.length} times between ${Math.min(...readings)} and ${Math.max(...readings)}`
      : evidence === 'declared by the person'
        ? ', declared by the person'
        : ''
  if (state !== 'value')
    return `${metric}: ${state === 'waiting' ? 'waits for its value' : state}${detail ? ` (${detail})` : ''}. ${target.replace(/^it/, 'It')}`
  return role === 'measure'
    ? `${metric}: ${value} now${times}. ${target}`
    : `${metric}: ${value} now${times}, and ${target}`
}
