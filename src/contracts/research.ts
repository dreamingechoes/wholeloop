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
import { changeFlow, clientSession, intendedReader, strings } from './shared.js'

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

/** The sources at the start are the ones the brief has to account for. */
export const researchStart = {
  flow: optional(changeFlow),
  slug: string,
  question: string,
  budget: number,
  sources: optional(array(researchPlace)),
}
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

/** A manual second look may use an alternative picked after the writer finished. */
export const reservedCost = object({ ...checkCost.properties, insteadOf: optional(intendedReader) })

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

/** What one reader brought from its source (#526). A result is there once another one went back to it. */
export const foundFinding = object({
  number: number,
  finding: string,
  where: string,
  /** The answer would rest on it, so it is the first to be looked at again. */
  matters: optional(literal(true)),
  result: optional(sourceResult),
  note: optional(string),
})
export const researchTurn = object({
  /** The turn went back to the source with what another one had found. */
  refutes: optional(literal(true)),
  client: string,
  model: nullable(string),
  insteadOf: optional(intendedReader),
  at: string,
  seconds: number,
  tokens: nullable(number),
  conversation: optional(clientSession),
  /** Why it left no answer. */
  problem: optional(string),
})
/** One question of a research, for one source. */
export const researchAngleFields = {
  angle: string,
  source: string,
  question: string,
  /** The file that asks it in every research. */
  file: optional(string),
  /** Why this research does without it. */
  skipped: optional(string),
  findings: array(foundFinding),
  /** The reader ended by saying that this is all. Without it, half an answer would look whole. */
  read: optional(literal(true)),
  /** What the reader looked for and did not find. */
  missing: optional(string),
  turns: array(researchTurn),
  /** The client at work now, so an interrupted research can stop it before it starts another. */
  working: optional(
    object({
      refutes: optional(literal(true)),
      client: string,
      model: nullable(string),
      insteadOf: optional(intendedReader),
      at: string,
      pid: number,
      process: optional(string),
    }),
  ),
}
export const researchAngle = object(researchAngleFields)
/** What the readers of one angle spent. */
export const angleCost = object({
  angle: string,
  source: string,
  client: string,
  model: nullable(string),
  turns: number,
  seconds: number,
  tokens: nullable(number),
})
/** A source that the research had to ask, and that the person did without. */
export const doneWithout = object({ source: string, note: string })
export const briefCount = object({ findings: number, unknowns: number })

export const angleProposed = {
  angle: string,
  source: string,
  question: string,
  file: optional(string),
  skipped: optional(string),
}
export const angleReading = {
  angle: string,
  refutes: optional(literal(true)),
  client: string,
  model: nullable(string),
  insteadOf: optional(intendedReader),
  pid: number,
  process: optional(string),
}
export const angleFound = {
  angle: string,
  finding: string,
  where: string,
  matters: optional(literal(true)),
}
export const angleRead = { angle: string, missing: optional(string) }
export const angleLooked = {
  angle: string,
  finding: number,
  result: sourceResult,
  note: optional(string),
}
export const angleTurnEnded = {
  angle: string,
  refutes: optional(literal(true)),
  client: string,
  model: nullable(string),
  insteadOf: optional(intendedReader),
  /** When it started. */
  started: string,
  seconds: number,
  tokens: nullable(number),
  conversation: optional(clientSession),
  problem: optional(string),
}
