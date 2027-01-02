// The same run record drives the headless report, status and factory summary.

import { approvePlan } from './approval.js'
import { forecastResult } from './forecast.js'
import { policyRecord } from './policy.js'
import { projectProblem } from './project-problem.js'
import { planReviews, reviewSummary } from './review.js'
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
import { clientSession, difficultyLevel, strings, taskDifficulty } from './shared.js'

export const headlessStep = oneOf('plan', 'build', 'pull request')
/** What a turn did for the checks that the builder does not see. */
export const reservesTurn = oneOf('rules', 'second look')
/** The steps that use a model. wl runs the pull request step by itself. */
export const modelStep = oneOf('plan', 'build')
/** A null model is the client's own default. */
export const stepChoice = object({ client: string, model: nullable(string) })
export const stepChoices = object({
  plan: stepChoice,
  build: stepChoice,
  /** Present when another model reviews the build. The review belongs to the build step. */
  review: optional(stepChoice),
  /** Present when a setting names another client or model for these levels. */
  levels: optional(object({ easy: stepChoice, hard: stepChoice })),
})
/** What a step would run with now, and the settings that decide it. */
export const stepSource = object({
  step: modelStep,
  /** The difficulty this is for, once the settings tell them apart. */
  level: optional(difficultyLevel),
  client: string,
  model: nullable(string),
  clientFrom: string,
  modelFrom: nullable(string),
})
/** What the review of a build would run with, while the setting is on. */
export const reviewSource = object({
  client: string,
  model: nullable(string),
  clientFrom: string,
  modelFrom: nullable(string),
  /** The model that builds would review its own work. */
  sameAsBuild: boolean,
})
/** What one angle of a review would run with, or what looks a second time at its findings. */
export const angleSource = object({
  angle: string,
  client: string,
  model: nullable(string),
  clientFrom: string,
  modelFrom: nullable(string),
})
/** What the check of a brief would run with, while the setting is on. */
export const checkSource = object({
  client: string,
  model: nullable(string),
  clientFrom: string,
  modelFrom: nullable(string),
})
/** What one client and model spent, over the steps it worked on. */
export const modelCost = object({
  client: string,
  model: nullable(string),
  steps: array(headlessStep),
  /** These turns wrote reserved checks, or read them a second time (#684). */
  reserved: optional(literal(true)),
  /** These turns reviewed builds, which costs apart from making them. */
  review: optional(literal(true)),
  /** The work each reviewer actually attempted. Earlier summaries have no breakdown. */
  readings: optional(strings),
  /** These turns checked the findings of a brief, and belong to no step of a headless run. */
  check: optional(literal(true)),
  /** These turns read the sources of a research, outside any headless run. */
  reader: optional(literal(true)),
  /** These turns wrote the case against a decision (#528). */
  against: optional(literal(true)),
  turns: number,
  tokens: nullable(number),
  seconds: number,
})
/**
 * Refused commands that changed nothing, so the turn could go on: looks at the repository and, among
 * them in `checks`, project checks that wl check has to run instead.
 */
export const refusedLooks = object({
  count: number,
  first: string,
  checks: optional(number),
  /** Attempts to start the app, which wl check does for the criteria that need it. */
  starts: optional(number),
  /** Attempts to commit, which only wl does. */
  commits: optional(number),
  /** Scripts that the model wrote in the command, when nobody was there to decide. */
  scripts: optional(number),
})
/** Refused reads and searches of files, which changed nothing. The run went on after them. */
export const refusedReads = object({ count: number, first: string })
// The same attribution is needed before a turn for crash accounting and
// after it for the controller, regardless of which question it answered.
export const readerMark = {
  insteadOf: optional(stepChoice),
  reserves: optional(reservesTurn),
}
/** Written before and during a turn, so another controller can finish what a dead one left. */
export const turnStarted = {
  step: headlessStep,
  review: optional(string),
  /** How many questions the review still asks. Their turns end one by one after this. */
  angles: optional(number),
  ...readerMark,
  using: optional(stepChoice),
  reserved: object({ tokens: number, seconds: number }),
  /** The version of wl that started it. Earlier records do not have it. */
  wl: optional(string),
}
export const headlessTurn = object({
  ...readerMark,
  step: headlessStep,
  /** The id of the review, when the turn read a build instead of making it. */
  review: optional(string),
  /** The one question it answered, in a review from several angles. */
  angle: optional(string),
  /** It tried to refute what that angle found. */
  refutes: optional(literal(true)),

  at: string,
  seconds: number,
  tokens: nullable(number),
  /** The client recorded no usage for the turn, so tokens is all it was allowed to use. */
  allowance: optional(literal(true)),
  inputTokens: optional(nullable(number)),
  recorded: strings,
  /** The client's last message in a turn that did not finish its step, such as a question. */
  message: optional(string),
  refused: optional(literal(true)),
  /** The refused command that ended this turn. */
  denied: optional(string),
  looks: optional(refusedLooks),
  reads: optional(refusedReads),
  /** The turn repeated a refused one with the rule it had missed. */
  corrected: optional(literal(true)),
  /** The controller died during the turn. A later one measured it from the client's own record. */
  interrupted: optional(literal(true)),
  session: optional(clientSession),
  /** What the turn ran with. Absent when the step uses no model. */
  client: optional(string),
  model: optional(nullable(string)),
  /** Where its client ran, when it was not on this machine (#609). */
  environment: optional(string),
  /** It ended because its client said nothing for these seconds, with no command at work. */
  silent: optional(number),
})
/** A build whose checks failed goes on with the model of a more difficult level, once in a run. */
export const headlessMove = object({
  from: difficultyLevel,
  to: difficultyLevel,
  before: stepChoice,
  after: stepChoice,
  /** The failed attempts that moved it. */
  attempts: number,
})
/** The recorded move, with its time. */
export const movedUp = object({ at: string, ...headlessMove.properties })
/** How the headless builds of one level went with one model. */
export const difficultyRow = object({
  level: difficultyLevel,
  client: string,
  model: nullable(string),
  builds: number,
  passedFirst: number,
  /** The builds that went on with the model of a more difficult level. */
  movedUp: number,
  tokens: nullable(number),
  seconds: number,
})
export const headlessStop = object({
  reason: oneOf('endpoint', 'refused', 'person', 'limit', 'client', 'timeout'),
  message: string,
  next: string,
  fingerprint: optional(string),
  step: optional(headlessStep),
  /** The comments of the pull request that the person was told about. */
  comments: optional(array(string)),
  /** The build was committed, and its review is what stopped. */
  review: optional(literal(true)),
  /** The review did not let the build through, so only one of the choices in next goes on (#523). */
  held: optional(literal(true)),
  /** The criteria that only the person can check. The run goes on once they said how each one is. */
  criteria: optional(array(object({ criterion: string, met: optional(boolean) }))),
  /** The change of the task that the person is asked about, so that it is asked once (#665). */
  task: optional(string),
  /** The person is asked about criteria that wl proposed, or refused them (#546). */
  proposal: optional(oneOf('open', 'question', 'refused')),
  /**
   * Nobody is needed. The run goes on by itself from this moment: the allowance of the day ended
   * (#568), or the problem was not in the task (#549).
   */
  resumes: optional(string),
  /** Nothing failed: wl was updated between two steps, and the new one takes the next. */
  updated: optional(literal(true)),
  /** What kept the task from working, when any other task would have met it too. */
  project: optional(projectProblem),
  /** The draft becomes ready once the checks of its host pass, with nobody typing (#524). */
  waiting: optional(literal(true)),
})
/** When a controller was last known to work on a run it never finished, and at which step. */
export const headlessInterruption = object({
  at: string,
  step: optional(headlessStep),
  review: optional(string),
  reserves: optional(reservesTurn),
  /** The person ended it with wl factory stop --now. */
  person: optional(literal(true)),
})
export const headlessState = object({
  started: string,
  client: string,
  model: nullable(string),
  /** Fixed when the run starts, so a setting changed later does not affect it. */
  steps: optional(stepChoices),
  turns: array(headlessTurn),
  movedUp: optional(movedUp),
  stop: optional(headlessStop),
  /** The turn in progress. */
  current: optional(
    object({
      step: headlessStep,
      at: string,
      review: optional(string),
      angles: optional(number),
      reserves: optional(reservesTurn),
    }),
  ),
  /** Set when read, or once recovered: the controller is gone and the work waits to go on. */
  interrupted: optional(headlessInterruption),
  /** Set when read: a lock that does not say who holds it, for the person to look at. */
  lock: optional(string),
})
// Older reports have the turns only. Keep the compact account optional
// so a saved report does not gain a result that nobody recorded.
export const recordedPhase = object({
  phase: string,
  round: number,
  readers: strings,
  result: string,
  tokens: nullable(number),
  current: optional(literal(true)),
})
export const headlessReport = object({
  history: optional(array(recordedPhase)),
  run: string,
  slug: string,
  endpoint: string,
  started: string,
  client: string,
  model: nullable(string),
  steps: optional(stepChoices),
  difficulty: optional(taskDifficulty),
  movedUp: optional(movedUp),
  turns: array(headlessTurn),
  models: optional(array(modelCost)),
  forecasts: optional(array(forecastResult)),
  review: optional(reviewSummary),
  /** The rounds of its spec, when they come before the approval (#527). */
  planReviews: optional(planReviews),
  stop: headlessStop,
  /** The spec that the stop asks the person to approve. */
  approve: optional(approvePlan),
  decisions: array(policyRecord),
  pullRequest: nullable(string),
  warning: optional(string),
})
