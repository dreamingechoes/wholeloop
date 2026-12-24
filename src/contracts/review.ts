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
import { clientSession, strings } from './shared.js'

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
export const findingLevel = oneOf('serious', 'important', 'minor')
const finding = {
  file: string,
  line: number,
  note: string,
  /** The question that found it, in a review with several. */
  angle: optional(string),
  level: optional(findingLevel),
}
export const reviewFinding = object(finding)
/** What wl counted for one angle. Null when it has no answer. */
export const angleScore = object({ angle: string, score: nullable(number) })
/** A finding of one angle, and what the second reviewer said about it (#519). */
const foundByAngle = {
  number: number,
  file: string,
  line: number,
  note: string,
  level: findingLevel,
  /** Its line is not part of the change. This is how the change makes it a problem. */
  because: optional(string),
  /** Its line is not part of the change and nobody said why it matters, so it does not count. */
  apart: optional(literal(true)),
  verdict: optional(oneOf('confirmed', 'refuted', 'unsure')),
  reason: optional(string),
}
export const angleFinding = object(foundByAngle)
/** One turn of an angle: the reader, or the second reviewer that tries to refute what it found. */
export const angleTurn = object({
  refutes: optional(literal(true)),
  client: string,
  model: nullable(string),
  at: string,
  seconds: number,
  tokens: nullable(number),
  session: optional(clientSession),
  /** Why the turn left nothing that counts. */
  problem: optional(string),
})
export const angleReview = object({
  angle: string,
  /** Identifies the text of the question, so a changed question is asked again. */
  question: string,
  client: string,
  model: nullable(string),
  refuter: object({ client: string, model: nullable(string) }),
  /** Set once the reader finished, also with no findings. */
  read: optional(literal(true)),
  findings: array(angleFinding),
  turns: array(angleTurn),
  /** The client at work now, so an interrupted review can stop it before it starts another. */
  working: optional(
    object({
      refutes: optional(literal(true)),
      at: string,
      pid: number,
      process: optional(string),
      session: optional(string),
    }),
  ),
  /** From 0 to 10. Null while the angle has no answer. */
  score: nullable(number),
})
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
  /** Present in a review from several angles. */
  angles: optional(array(angleReview)),
  /** Angles that were chosen and not asked, such as one for files that the change leaves alone. */
  skipped: optional(array(object({ angle: string, reason: string }))),
  /** What the change does to the questions of the repository. It was reviewed with those of its base. */
  editsAngles: optional(strings),
  /** The time that the whole review took, over every command that worked on it. */
  seconds: optional(number),
  /** The run that asked for it by itself, whose own record has its turns. */
  run: optional(string),
})
/** What one angle found with one model, over the reviews of a repository. */
export const angleRow = object({
  angle: string,
  client: string,
  model: nullable(string),
  /** Those in which it answered. */
  reviews: number,
  confirmed: number,
  refuted: number,
  unsure: number,
  minor: number,
  tokens: nullable(number),
  seconds: number,
})
/** One question that a review can ask, and what would answer it now. */
export const angleEntry = object({
  name: string,
  about: string,
  source: oneOf('built-in', 'repository', 'user'),
  file: optional(string),
  when: optional(strings),
  chosen: boolean,
  /** The repository asks it of everybody. */
  required: optional(literal(true)),
  client: string,
  model: nullable(string),
  clientFrom: string,
  modelFrom: nullable(string),
  /** Only when one angle was asked for by its name. */
  question: optional(string),
})
/** What a review from several angles says, computed from its findings. */
export const reviewResult = object({
  state: oneOf('complete', 'incomplete'),
  scores: array(angleScore),
  findings: array(object({ ...foundByAngle, angle: string })),
  /** What was found and does not count. */
  leftOut: object({ minor: number, refuted: number, apart: number }),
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
  /** The score of each angle, when the review had several. */
  scores: optional(array(angleScore)),
  /** The finding's number, counted from 1, and why the build did not change the code for it. */
  answers: array(object({ finding: number, reason: string })),
  /** The build is addressing the findings, or already did. */
  followUp: optional(oneOf('open', 'done')),
})
/** The same for the reports: what is still open, and every answer next to its finding. */
export const reviewSummary = object({
  reviews: number,
  open: array(reviewFinding),
  scores: optional(array(angleScore)),
  answers: array(object({ ...finding, reason: string })),
})
