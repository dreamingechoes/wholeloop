// Factory status and reports share the recorded queue, stop and cost shapes.

import { goalAmount } from './goal.js'
import {
  headlessInterruption,
  headlessStop,
  modelCost,
  refusedLooks,
  refusedReads,
} from './headless.js'
import { maintenanceRun } from './maintenance.js'
import { agreedCriteria, laterRecord, policyRecord, trackerFields } from './policy.js'
import { reviewSummary } from './review.js'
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
import { actionSeenRecord } from './seen.js'
import { runLink, strings } from './shared.js'
import { signalRun } from './signals.js'

/** A watch keeps its own log, and says there which version of wl works. Earlier records do not. */
export const watchStarted = {
  interval: number,
  parallel: number,
  pid: number,
  wl: optional(string),
}
/** The last move of the card of a task, and why it did not happen (#547). */
export const cardMove = object({
  state: oneOf('taken', 'waiting', 'review', 'done', 'returned'),
  /** What the team calls it. */
  name: string,
  /** left: the card was not where wl put it, because somebody had moved it. */
  outcome: oneOf('attempted', 'moved', 'left', 'failed'),
  detail: optional(string),
})

export const escalationKind = oneOf('question', 'decision', 'refusal', 'limit')
export const notificationState = oneOf('attempted', 'sent', 'failed')
/** One stop that needed the person, from the moment the run was parked to how it ended. */
export const escalation = object({
  run: string,
  slug: string,
  kind: escalationKind,
  message: string,
  next: string,
  url: optional(string),
  since: string,
  waited: number,
  sends: number,
  notification: optional(notificationState),
  answered: optional(string),
  ended: optional(
    object({
      at: string,
      how: oneOf(
        'answered',
        'answer refused',
        'continued by the person',
        'stopped again',
        'integrated',
        'merged',
        'closed',
        'dropped',
      ),
    }),
  ),
})
/** What stays in the queue, and why. */
export const leftItem = object({
  id: string,
  title: string,
  reason: string,
  /** What the person can do about it. Without it, it goes on by itself. */
  next: optional(string),
  /** It waits because of who opened it, or because nobody can say it of any task of this queue (#706). */
  author: optional(oneOf('task', 'queue')),
})
/** A pull request that queued work waits for, with the items that its merge lets go on. */
export const awaitedMerge = object({ url: string, frees: strings })
/** Why the factory takes nothing new although there is work, and what solves it (#549). */
export const intakePause = object({
  kind: oneOf('base', 'sign-in', 'limit', 'service', 'repeated'),
  message: string,
  next: string,
  since: string,
  /** When it looks again without anybody. */
  until: optional(string),
  client: optional(string),
  /** The environment of the turns that did not start (#609). */
  environment: optional(string),
  /** Not written any more, since the notices keep it (#550). A state that has it is still valid. */
  told: optional(oneOf('sent', 'failed', 'nobody')),
})
const queueStanding = {
  /** The queue was read, and nothing in it is left to take. */
  empty: optional(literal(true)),
  paused: optional(intakePause),
  left: optional(array(leftItem)),
  /** Set when nothing in the queue can start before a merge, the one that frees most first. */
  merges: optional(array(awaitedMerge)),
}
export const factoryWatch = object({
  started: string,
  pid: number,
  process: optional(string),
  interval: number,
  pass: number,
  nextPass: optional(string),
  waiting: optional(string),
  active: strings,
  notes: optional(strings),
  ...queueStanding,
  /** Set when read: the recorded process is no longer running. */
  stale: optional(literal(true)),
})
const clientSignIn = object({
  client: string,
  state: oneOf('signed in', 'signed out', 'unknown', 'not found'),
})
/** The process that keeps the watch going without a terminal, and what it is doing (#548). */
export const factoryService = object({
  /** The version of wl that started it. Earlier records do not have it. */
  wl: optional(string),
  /** The version that it took the place of, when the last start was with another one. */
  before: optional(string),
  pid: number,
  process: optional(string),
  started: string,
  state: oneOf('watching', 'waiting', 'stopped', 'pausing', 'gave up', 'ended'),
  since: string,
  message: optional(string),
  until: optional(string),
  /** How many times in a row it ended by an error. */
  failures: number,
  failure: optional(string),
  /** Whether the person heard that it gave up. */
  told: optional(oneOf('sent', 'failed', 'nobody')),
  /** Set when read: the recorded process is no longer running. */
  stale: optional(literal(true)),
})
export const factoryServiceReport = object({
  system: oneOf('launchd', 'systemd'),
  name: string,
  file: string,
  installed: boolean,
  /** Whether the system has it, for this session and the next ones. */
  loaded: boolean,
  /** The wl that its file starts. Absent in a file that names none, from an earlier version. */
  program: optional(string),
  /** That wl is not there any more, so the service cannot start. */
  gone: optional(literal(true)),
  /** How the last process that the system started ended. */
  exit: optional(number),
  /** The person stopped it, and it stays so until wl factory start. */
  held: boolean,
  process: optional(factoryService),
  /** Set after an install: whether wl answered from the process that the system started. */
  answered: optional(boolean),
  log: string,
  last: optional(strings),
  runs: optional(string),
  content: optional(string),
  /** Whether each client that the settings name can work from the service. */
  clients: optional(array(clientSignIn)),
  /** What only the person can do. */
  missing: optional(array(object({ why: string, command: string }))),
  /** Absent when nothing was changed because --apply was not given. */
  done: optional(oneOf('installed', 'removed', 'already')),
})
export const factoryServiceCheck = object({ store: string, clients: array(clientSignIn) })
export const factoryState = object({
  phase: oneOf('running', 'stopping', 'stopped'),
  started: string,
  /** Absent when it ended for a reason that is not in this list, which the message says. */
  reason: optional(oneOf('empty', 'limit', 'policy', 'requested', 'queue', 'integration')),
  message: optional(string),
  notes: optional(array(string)),
  integrationPullRequest: optional(string),
  ...queueStanding,
  watch: optional(factoryWatch),
})
const factoryCost = object({
  seconds: number,
  tokens: nullable(number),
  /** The same cost for each client and model of the headless turns. */
  models: optional(array(modelCost)),
})
export const factoryReport = object({
  factory: nullable(factoryState),
  /** After wl factory stop --now: the commands that it ended, and what may go on. */
  endedNow: optional(object({ ended: strings, left: strings })),
  service: optional(factoryService),
  items: array(
    object({
      ...trackerFields,
      run: string,
      slug: string,
      requeuedFrom: optional(runLink),
      /** Why it went before the rest of the queue. */
      chosen: optional(string),
      /** What wl proposed for a task without criteria. */
      criteria: optional(agreedCriteria),
      endpoint: string,
      pullRequest: nullable(string),
      /** What the code host last said of it, and the follow-up it is on. */
      pullStatus: optional(string),
      followUps: optional(number),
      decisions: array(policyRecord),
      later: optional(array(laterRecord)),
      stop: optional(headlessStop),
      interrupted: optional(headlessInterruption),
      cost: factoryCost,
      /** In all the turns of the item. */
      looks: optional(refusedLooks),
      reads: optional(refusedReads),
      /** What the review by another model left for the person. */
      review: optional(reviewSummary),
      comment: optional(oneOf('attempted', 'sent', 'unconfirmed')),
      card: optional(cardMove),
      seen: optional(array(actionSeenRecord)),
      /** The routine that proposed the item, which is not from the queue. */
      maintenance: optional(maintenanceRun),
      signal: optional(signalRun),
      /** The goal that it is an attempt of, with what it moved. */
      goal: optional(
        object({
          run: string,
          slug: string,
          before: optional(goalAmount),
          after: optional(goalAmount),
        }),
      ),
    }),
  ),
  total: factoryCost,
  escalations: optional(array(escalation)),
  /** The drafts of a step that the policy took. Only the person sends one (#647). */
  messages: optional(array(object({ slug: string, audience: string, text: string }))),
  warning: optional(string),
})
/** The queue as the next pass would take it. Reading it changes nothing. */
/** A task that a person reads before the factory takes it, with the commands that it would run (#706). */
export const factoryAccept = object({
  id: string,
  title: string,
  body: string,
  url: string,
  author: optional(string),
  commands: strings,
  accepted: boolean,
})
export const factoryNext = object({
  order: strings,
  next: array(object({ ...trackerFields, why: string, requeuedFrom: optional(runLink) })),
  left: array(leftItem),
  merges: array(awaitedMerge),
  /** Items with work in progress, or in a pull request. */
  started: array(object({ id: string, run: string, slug: string })),
  /** Stopped runs that go on before any item. */
  resumes: strings,
  waiting: optional(string),
  notes: strings,
})
export const answerReport = object({
  run: string,
  slug: string,
  answer: string,
  question: string,
  watching: boolean,
  next: string,
})
