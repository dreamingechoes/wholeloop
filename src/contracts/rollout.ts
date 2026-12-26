// Rollout evidence and the approved launch text are read by release, status and the rollout skill.
import {
  array,
  boolean,
  literal,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
} from './schema.js'
import { clientSession } from './shared.js'

export const releaseLaunch = object({
  notes: nullable(string),
  checklist: array(object({ text: string, checked: boolean })),
})
export const exposure = object({
  percent: nullable(number),
  evidence: oneOf('observed', 'declared by the person', 'unavailable'),
  channel: oneOf('command', 'client-tool', 'person'),
  detail: optional(string),
  call: optional(object({ session: clientSession, id: string, excerpt: optional(string) })),
})
export const rolloutDecision = oneOf('widen', 'hold', 'rollback')
const correction = optional(oneOf('adopt', 'restore'))
const draft = object({
  audience: string,
  text: string,
  skill: optional(string),
  evidence: literal('prepared'),
})
const criterion = object({
  kind: oneOf('entry', 'exit', 'rollback', 'guardrail'),
  text: string,
  met: nullable(boolean),
  value: optional(string),
  note: optional(string),
  confirm: optional(string),
  reading: optional(string),
  blocking: optional(boolean),
  /** A guardrail that is not held, or a condition to go back that is met (#647). */
  crossed: optional(literal(true)),
  evidence: oneOf('observed', 'declared by the person', 'unavailable'),
})
/** The policy that decided a step. Without it, the person did. */
const byPolicy = optional(string)
const pending = object({
  id: string,
  decision: oneOf('widen', 'rollback'),
  correction,
  note: string,
  percent: number,
  step: nullable(number),
  change: string,
  messages: array(draft),
  evidence: literal('prepared'),
  policy: byPolicy,
  /** What the policy read before it decided. */
  numbers: optional(array(criterion)),
  /** The command ended and the source still says another percentage. */
  failed: optional(object({ at: string, reason: string })),
})
export const rollout = object({
  flag: string,
  step: nullable(number),
  exposure,
  drift: optional(object({ recorded: number, observed: number })),
  bindingDeclined: optional(string),
  baselineProblems: optional(array(string)),
  criteria: array(criterion),
  due: oneOf('observe', 'decide', 'apply', 'complete'),
  pending: nullable(pending),
  decision: nullable(
    object({ decision: rolloutDecision, note: string, correction, policy: byPolicy }),
  ),
  /** Why the policy does not go on by itself, until its cause ends. */
  held: optional(object({ at: string, reason: string, next: string })),
  steps: array(
    object({
      id: string,
      step: nullable(number),
      exitMet: optional(boolean),
      decision: oneOf('widen', 'rollback'),
      correction,
      at: string,
      note: string,
      exposure,
      messages: array(draft),
      policy: byPolicy,
      numbers: optional(array(criterion)),
    }),
  ),
  sent: array(
    object({
      activity: string,
      audience: string,
      note: string,
      evidence: literal('declared by the person'),
    }),
  ),
})
