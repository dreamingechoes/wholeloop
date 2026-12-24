// Host observations and local reviews are evidence tied to a particular commit.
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
  /** Whether the author can write to the repository, as the host says. */
  writes: optional(boolean),
})
export const hostCheck = object({
  name: string,
  workflow: string,
  state: string,
  bucket: string,
  required: boolean,
  link: optional(string),
  output: optional(string),
  /** It also fails on the commit that the change started from. */
  failsOnBase: optional(literal(true)),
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
  /** Comments of accounts that cannot write, which no follow-up addresses and the person reads. */
  waiting: optional(array(hostComment)),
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
/**
 * What another model said about a headless build, and how the build answered. It is advice: only
 * the person's own review, recorded by wl policy review, can authorize anything.
 */
export const modelReview = object({
  id: string,
  commit: string,
  tree: string,
  findings: array(reviewFinding),
  /** The finding's number, counted from 1, and why the build did not change the code for it. */
  answers: array(object({ finding: number, reason: string })),
  /** The build is addressing the findings, or already did. */
  followUp: optional(oneOf('open', 'done')),
})
/** The same for the reports: what is still open, and every answer next to its finding. */
export const reviewSummary = object({
  reviews: number,
  open: array(reviewFinding),
  answers: array(object({ file: string, line: number, note: string, reason: string })),
})
