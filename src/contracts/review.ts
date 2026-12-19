// Host observations and local reviews are evidence tied to a particular commit.
import { array, boolean, nullable, number, object, oneOf, optional, string } from './schema.js'
import { strings } from './shared.js'

export const hostComment = object({
  id: string,
  kind: oneOf('comment', 'review', 'inline'),
  author: string,
  body: string,
  at: string,
  url: optional(string),
  path: optional(string),
  line: optional(number),
  requested: optional(boolean),
})
export const hostCheck = object({
  name: string,
  workflow: string,
  state: string,
  bucket: string,
  required: boolean,
  link: optional(string),
  output: optional(string),
})
export const prObservation = object({
  url: string,
  head: string,
  state: string,
  ci: oneOf('passed', 'failed', 'pending', 'none'),
  checks: array(hostCheck),
  comments: array(hostComment),
  reviewDecision: nullable(string),
})
export const hostFeedback = object({
  head: string,
  checks: array(hostCheck),
  comments: array(hostComment),
})
export const reviewFinding = object({ file: string, line: number, note: string })
export const reviewSession = object({
  id: string,
  target: string,
  url: nullable(string),
  head: string,
  base: string,
  started: string,
  finished: optional(string),
  folder: string,
  intent: string,
  paths: strings,
  previous: optional(string),
  answers: array(hostComment),
  findings: array(reviewFinding),
  posted: optional(oneOf('attempted', 'sent')),
})
