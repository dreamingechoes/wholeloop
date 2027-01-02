// The events of a turn and of the factory, which happen with nobody there. events.ts has the rest.
import { event } from './event-envelope.js'
import {
  cardMove,
  escalationKind,
  intakePause,
  leftItem,
  notificationState,
  watchStarted,
} from './factory.js'
import {
  headlessInterruption,
  headlessMove,
  headlessStep,
  headlessStop,
  headlessTurn,
  stepChoices,
  turnStarted,
} from './headless.js'
import { angleScore, reviewFinding } from './review.js'
import { array, nullable, number, oneOf, optional, string } from './schema.js'
import { actionSeen } from './seen.js'
import { clientSession, strings } from './shared.js'

/** In the order of the published schema. */
export const unattendedEvents = [
  event('factory.worktree', { path: string }),
  event('factory.stopped', { stop: headlessStop }),
  event('factory.commented', { state: oneOf('attempted', 'sent', 'unconfirmed') }),
  event('factory.moved', { card: cardMove }),
  event('factory.seen', { seen: actionSeen }),
  // A watch keeps its own log. These have no run: `run` carries the watch's id.
  event('factory.watch-started', watchStarted),
  event('factory.passed', {
    pass: number,
    queued: number,
    answered: number,
    waiting: optional(string),
    notes: optional(strings),
    /** What stays in the queue for a reason that no earlier pass told. */
    left: optional(array(leftItem)),
  }),
  // The intake stopped for a problem of the project, and went on once it was solved (#549).
  event('factory.paused', { pause: intakePause }),
  event('factory.unpaused', { since: string }),
  event('factory.watch-ended', { reason: string, message: string }),
  event('factory.escalated', {
    kind: escalationKind,
    message: string,
    next: string,
    url: optional(string),
  }),
  event('factory.notified', { state: notificationState }),
  event('factory.answered', { id: string, text: string }),
  event('factory.resumed', { answer: string }),
  event('factory.answer-refused', { answer: string, message: string }),
  event('headless.started', {
    client: string,
    model: nullable(string),
    steps: optional(stepChoices),
  }),
  event('headless.turn-started', turnStarted),
  event('headless.client', { pid: number, process: optional(string) }),
  event('headless.conversation', { conversation: clientSession }),
  event('headless.interrupted', {
    interruption: headlessInterruption,
    found: strings,
    done: strings,
  }),
  // The person ended everything at once, so an interruption is theirs and says nothing of the work.
  event('headless.ended', { commands: strings }),
  event('headless.turn', { turn: headlessTurn }),
  event('headless.moved-up', headlessMove.properties),
  // Another model read the commit. It never counts as the person's review, policy.reviewed.
  event('headless.reviewed', {
    review: string,
    commit: string,
    tree: string,
    findings: array(reviewFinding),
    scores: optional(array(angleScore)),
  }),
  event('headless.stopped', { stop: headlessStop }),
  event('headless.refused', { step: headlessStep, message: string, next: string }),
  event('headless.replied', {
    id: string,
    text: optional(string),
    fingerprint: optional(string),
    conversation: clientSession,
  }),
] as const
