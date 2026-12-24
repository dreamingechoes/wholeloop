// What a second model said about the findings of a brief (#456). Shared by the recorded events, the
// projected state and every report that shows a finding.
import {
  array,
  literal,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  type Value,
} from './schema.js'
import { clientSession, strings } from './shared.js'

export const sourceResult = oneOf('supported', 'unsupported', 'unchecked')
export type SourceResult = Value<typeof sourceResult>

/** How a finding or the answer reads now. The note says what the source says, or why it is open. */
const standing = { result: sourceResult, note: optional(string) }
export const briefResults = object({
  answer: object(standing),
  findings: array(object({ finding: string, ...standing })),
})

/** A place that a research can ask. The repository and the web have no channel. */
export const placeFields = {
  name: string,
  channel: optional(oneOf('tool', 'command', 'person')),
  source: optional(string),
  about: optional(string),
}
export const researchPlace = object(placeFields)
/** Where the findings of a finished brief come from, as the client's records say. */
export const researchSources = object({
  used: strings,
  /** Tools that were used and that the question does not list. */
  outside: strings,
  /** Why the records could not say it for every place. */
  unchecked: optional(string),
})

const recorded = { result: optional(sourceResult), note: optional(string) }
/** The last check of a brief. An entry without a result was not checked, or changed since. */
export const briefCheck = object({
  id: string,
  at: string,
  client: string,
  model: nullable(string),
  ended: optional(string),
  answer: object({ text: string, ...recorded }),
  findings: array(object({ finding: string, ...recorded })),
})

/** What each check spent. The tokens stay unknown when its turn could not be measured. */
export const checkCost = object({
  client: string,
  model: nullable(string),
  seconds: number,
  tokens: nullable(number),
})

export const checkStarted = {
  check: string,
  client: string,
  model: nullable(string),
  answer: string,
  findings: strings,
}
export const checkResultFields = {
  check: string,
  /** The number of the finding in the check, or null for the answer. */
  finding: nullable(number),
  result: sourceResult,
  note: optional(string),
}
export const checkEnded = {
  check: string,
  seconds: number,
  tokens: nullable(number),
  conversation: optional(clientSession),
  /** The client's records name the model that wrote the brief as the one that checked it. */
  sameModel: optional(literal(true)),
  /** Why some results are missing. */
  problem: optional(string),
}
