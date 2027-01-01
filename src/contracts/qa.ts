// A reader can suggest a case. Only the runner writes the execution and the report.
import { stepChoice } from './headless.js'
import { angleTurn, workingReader } from './review.js'
import {
  array,
  boolean,
  nullable,
  number,
  object,
  oneOf,
  optional,
  record,
  string,
  type Value,
} from './schema.js'
import { strings } from './shared.js'

const status = oneOf('met', 'not met', 'cannot tell')
const severity = oneOf('serious', 'important', 'minor')
export const qaAnswer = object({
  part: number,
  status,
  evidence: string,
  example: string,
  location: optional(string),
  severity: optional(severity),
  command: optional(string),
})
export const qaCheck = object({ file: string, mistake: string, evidence: string })
export const qaCase = object({
  part: number,
  command: string,
  output: string,
  exit: nullable(number),
  outcome: oneOf('passed', 'failed', 'invalid', 'environment', 'rejected', 'accepted', 'unsure'),
  reason: string,
  reader: string,
})
const task = object({
  name: string,
  // Recovery may precede loading the settings of the next reading.
  using: optional(stepChoice),
  turns: array(angleTurn),
  working: optional(workingReader),
  answer: optional(string),
})
const proof = object({
  reader: string,
  part: number,
  status,
  evidence: string,
  example: string,
  method: oneOf('read', 'ran'),
  location: optional(string),
})
const finding = object({
  severity,
  location: string,
  readers: strings,
  parts: array(number),
  reason: string,
})
export const qaReport = object({
  id: string,
  target: string,
  head: string,
  base: string,
  tree: string,
  round: number,
  state: oneOf('passed', 'failed', 'unable', 'unproven'),
  mode: oneOf('whole', 'each'),
  criteria: array(
    object({
      criterion: string,
      status,
      /** Only a person can confirm it, so no reader makes it met. */
      person: optional(boolean),
      parts: array(object({ part: number, text: string, status, answers: array(proof) })),
    }),
  ),
  findings: array(finding),
  notices: strings,
  missing: strings,
  tests: array(qaCheck),
  cases: array(qaCase),
  client: string,
  model: nullable(string),
  turns: array(object({ name: string, turn: angleTurn })),
})
export const qaReading = object({
  id: string,
  name: string,
  target: string,
  head: string,
  tree: string,
  base: string,
  key: string,
  round: number,
  mode: oneOf('whole', 'each'),
  readers: number,
  client: string,
  model: nullable(string),
  started: string,
  finished: optional(string),
  criteria: strings,
  /** The numbers of the criteria that the request leaves to a person. */
  person: optional(array(number)),
  checks: strings,
  parts: array(object({ criterion: number, text: string })),
  tasks: array(task),
  cases: record(qaCase),
  report: optional(qaReport),
})
export type QaReading = Value<typeof qaReading>
export type QaReport = Value<typeof qaReport>
export type QaCase = Value<typeof qaCase>
export type QaAnswer = Value<typeof qaAnswer>
export type QaCheck = Value<typeof qaCheck>
