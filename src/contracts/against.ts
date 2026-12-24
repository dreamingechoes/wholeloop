// The best case against one option of a decision, made by another reader from the recorded evidence
// (#528). It is advice, so nothing here says whether the decision can be taken.
import { array, literal, nullable, number, object, oneOf, optional, string } from './schema.js'
import { clientSession } from './shared.js'

export const decisionOption = oneOf('go', 'hold', 'drop', 'keep', 'iterate', 'remove')
/** One recorded fact, with where it comes from in the words that the person already saw. */
export const evidenceItem = object({ text: string, label: string })
const pointFields = {
  point: string,
  /** The numbers of the evidence that it uses. One without any does not count. */
  evidence: array(number),
}

export const caseStarted = {
  case: string,
  option: decisionOption,
  evidence: array(evidenceItem),
  client: string,
  model: nullable(string),
  pid: number,
  process: optional(string),
}
export const casePoint = { case: string, ...pointFields }
export const caseSettles = { case: string, settles: string }
export const caseEnded = {
  case: string,
  seconds: number,
  tokens: nullable(number),
  conversation: optional(clientSession),
  /** Why there is no case, or only a part of it. */
  problem: optional(string),
}

export const opposingCase = object({
  id: string,
  option: decisionOption,
  evidence: array(evidenceItem),
  points: array(object(pointFields)),
  /** Points that named no evidence. */
  dropped: number,
  settles: optional(string),
  client: string,
  model: nullable(string),
  at: string,
  seconds: number,
  tokens: nullable(number),
  problem: optional(string),
  /** The client that writes it, so that a command cut short can stop it. */
  working: optional(object({ pid: number, process: optional(string) })),
  /** A decision was recorded after it, so the next one needs its own. */
  decided: optional(literal(true)),
})
