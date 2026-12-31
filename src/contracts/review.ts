// Host observations and local reviews are evidence tied to a particular commit.
import { projectProblem } from './project-problem.js'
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
import { clientSession, intendedReader, strings } from './shared.js'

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
  /** In the review of a plan, what only the person can decide (#527). */
  asks: optional(string),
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
  /** It is apart because a part that this angle had already read has it, and it is not serious (#566). */
  late: optional(literal(true)),
  verdict: optional(oneOf('confirmed', 'refuted', 'unsure')),
  reason: optional(string),
  /** What only the person can decide, in the review of a plan (#527). */
  asks: optional(string),
  /** Found in an earlier round. The answer is why the build left the code as it was. */
  carried: optional(object({ answer: optional(string) })),
}
export const angleFinding = object(foundByAngle)
/** One turn of an angle: the reader, or the second reviewer that tries to refute what it found. */
export const angleTurn = object({
  insteadOf: optional(intendedReader),
  refutes: optional(literal(true)),
  client: string,
  model: nullable(string),
  at: string,
  seconds: number,
  tokens: nullable(number),
  session: optional(clientSession),
  /** Where its client ran, when it was not on this machine (#609). */
  environment: optional(string),
  /** Why the turn left nothing that counts. */
  problem: optional(string),
  /** Set when that was not about this review, such as the limit of an account. */
  project: optional(projectProblem),
})
// A recorded process belongs to its reader, even if the command that started it is gone.
export const workingReader = object({
  using: optional(intendedReader),
  refutes: optional(literal(true)),
  at: string,
  pid: number,
  process: optional(string),
  session: optional(string),
})
export const angleReview = object({
  angle: string,
  /** Identifies the text of the question, so a changed question is asked again. */
  question: string,
  client: string,
  model: nullable(string),
  refuter: object({ client: string, model: nullable(string) }),
  /** What a later round asks of this angle. Without it, it reads the whole change (#523). */
  look: optional(oneOf('changes', 'answers', 'kept')),
  /** What it read last: a tree, or the hash of a text. What it finds outside the rest is late (#566). */
  since: optional(string),
  /** Its last reading left nothing to correct, so it reads once the others pass. Whose reading it was. */
  waits: optional(object({ client: string, model: nullable(string) })),
  /** What it found before that holds nothing back, which it says again when it is still there. */
  small: optional(
    array(
      object({
        ...{ file: string, line: number, note: string, level: findingLevel },
        late: optional(literal(true)),
      }),
    ),
  ),
  /** Set once the reader finished, also with no findings. */
  read: optional(literal(true)),
  findings: array(angleFinding),
  turns: array(angleTurn),
  /** The client at work now, so an interrupted review can stop it before it starts another. */
  working: optional(workingReader),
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
  /** The round of a build with a minimum, counted since its last review that passed. */
  round: optional(number),
  /** Present in the review of a plan: whose it is, and the exact text that was read (#527). */
  plan: optional(object({ run: string, hash: string })),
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
  leftOut: object({ minor: number, refuted: number, apart: number, late: optional(number) }),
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

/**
 * A review of another model as the reports show it: what is still open, and every answer next to
 * its finding.
 */
export const reviewSummary = object({
  reviews: number,
  open: array(reviewFinding),
  scores: optional(array(angleScore)),
  answers: array(object({ ...finding, reason: string })),
  /** Only of a build with a minimum. */
  minimum: optional(number),
  passed: optional(boolean),
  accepted: optional(string),
})
/** What a build has to reach before its commit, as it was when the build started (#523). */
const acceptance = { mode: oneOf('whole', 'each'), rounds: number }
export const reviewGate = object({
  qa: optional(object(acceptance)),
  minimum: number,
  from: oneOf('repository', 'user'),
  flow: optional(literal(true)),
  rounds: number,
  angles: array(object({ angle: string, minimum: number })),
})
/** One complete review of a build with a minimum. An incomplete one is not a round. */
const round = {
  qa: optional(literal(true)),
  review: string,
  /** Counted since the last one that passed, or since a follow-up started. */
  round: number,
  tree: string,
  base: string,
  passed: boolean,
  scores: array(
    object({
      angle: string,
      score: nullable(number),
      minimum: number,
      client: string,
      model: nullable(string),
      /** Nothing that it looks at changed, so it was not asked again. */
      kept: optional(literal(true)),
      /** Something changed, and it did not read it because another angle was not content (#566). */
      waits: optional(literal(true)),
    }),
  ),
  findings: array(reviewFinding),
  /** What was found and holds nothing back. */
  aside: array(
    object({
      ...{ ...finding, why: oneOf('minor', 'refuted', 'apart'), reason: optional(string) },
      late: optional(literal(true)),
    }),
  ),
  /** What was minor or late in earlier rounds and is not here was solved since (#566). */
  whole: optional(literal(true)),
  /** Why no other round follows by itself. */
  stopped: optional(oneOf('rounds', 'no progress')),
}
export const gateRound = object(round)
/** A complete review of one exact text of a plan, before its approval (#527). */
export const planRound = object({
  review: string,
  round: number,
  /** The text that was read, and the commit whose code it was compared with. */
  hash: string,
  commit: string,
  /** Only with a minimum. */
  passed: optional(boolean),
  scores: array(
    object({
      angle: string,
      score: nullable(number),
      minimum: optional(number),
      client: string,
      model: nullable(string),
      waits: optional(literal(true)),
    }),
  ),
  skipped: optional(array(object({ angle: string, reason: string }))),
  findings: round.findings,
  aside: round.aside,
  whole: round.whole,
  stopped: round.stopped,
  /** The text once wl added to it the questions for the person, which waits for their answer. */
  asked: optional(string),
})
/** What the person went on with, although the plan had not reached its minimum. */
export const planAccepted = object({ note: string, review: optional(string) })
/** The person's decision to go on with what a review left open. */
const accepted = { review: string, tree: string, note: string }
export const acceptedReview = object(accepted)
/** What the review of a build found and only another spec settles, for the plan that takes it up (#569). */
export const replanned = object({
  review: string,
  findings: array(object({ file: string, line: number, note: string, reason: string })),
})
/** The minimum of a build with everything that happened at it. */
const series = {
  minimum: number,
  from: oneOf('repository', 'user'),
  flow: optional(literal(true)),
  rounds: number,
  angles: array(object({ angle: string, minimum: number })),
  used: number,
  reviews: array(
    object({
      ...round,
      /** With `spec`, the reason is what the spec has to decide before the finding can be corrected (#569). */
      answers: array(object({ finding: number, reason: string, spec: optional(literal(true)) })),
    }),
  ),
  stopped: optional(oneOf('rounds', 'no progress')),
  accepted: optional(object({ ...accepted, at: string })),
  base: optional(string),
}
export const gateState = object({ ...series, qa: optional(object({ ...series, ...acceptance })) })
/** Every review of a plan. Without a gate nobody asked for a minimum, and it is advice (#527). */
export const planReviews = object({
  gate: optional(reviewGate),
  used: number,
  reviews: array(planRound),
  stopped: round.stopped,
  accepted: optional(object({ note: string, review: optional(string), at: string })),
})
