// What the numbers of a release say by themselves, for a policy that decides with nobody there (#648).
// It is a rule and not a judgement: the same numbers always give the same answer, and anything that is
// not known leaves the decision with the person.
import type { checkpoint } from '../contracts/checkpoints.js'
import type { Value } from '../contracts/schema.js'
import { amountText } from '../metrics/value.js'

type Reading = Pick<Value<typeof checkpoint>, 'impact' | 'success'>
type Row = Reading['impact'][number]
export type Verdict =
  | { decision: 'keep' | 'iterate' | 'remove'; evidence: string }
  | { person: string }

/** A number after the change, with the one before it. */
function numberLine({ metric, value, unit, baseline, target }: Row): string {
  const before = baseline?.value == null ? '' : `, from ${amountText(baseline)}`
  return `${metric} is ${amountText({ value, unit })}${before}, with target ${target}`
}

/** Why a row cannot decide, or null. */
function unknown(row: Row): string | null {
  const { metric, state, met, evidence, channel, baseline } = row
  if (channel === 'person' || evidence !== 'observed') return `${metric} needs a person to read it`
  if (state !== 'value') return `${metric} has no data`
  if (met !== null) return null
  return baseline?.value == null ? `${metric} has no baseline` : `${metric} could not be compared`
}

/**
 * Keep, iterate or remove, or the reason why a person has to say it. A guardrail that is crossed
 * weighs more than anything that was reached.
 */
export function verdictOf({ impact, success }: Reading): Verdict {
  const measures = impact.filter(({ target }) => target?.trim())
  // Every line counts, also one that repeats a number. Its words cannot say that it only does that:
  // a command that failed was once left out because its line named a metric (#671).
  if (!measures.length && !success.length)
    return { person: 'its plan has nothing that wl can measure' }
  for (const row of measures) {
    const why = unknown(row)
    if (why) return { person: why }
  }
  const open = success.find(({ status }) => status !== 'passed' && status !== 'failed')
  if (open) return { person: `"${open.text}" needs a person` }
  const crossed = measures.filter(({ kind, met }) => kind === 'guardrail' && !met)
  const say = (rows: readonly Row[]) => rows.map(numberLine).join('; ')
  if (crossed.length)
    return { decision: 'remove', evidence: `A guardrail is crossed: ${say(crossed)}.` }
  const missed = measures.filter(({ met }) => !met)
  const failed = success.filter(({ status }) => status === 'failed').map(({ text }) => `"${text}"`)
  if (missed.length || failed.length)
    return {
      decision: 'iterate',
      evidence: `It did not reach what it was for: ${[say(missed), ...failed].filter(Boolean).join('; ')}.`,
    }
  const passed = success.map(({ text }) => `"${text}"`)
  return {
    decision: 'keep',
    evidence: `It did what it was for: ${[say(measures), ...passed].filter(Boolean).join('; ')}.`,
  }
}
