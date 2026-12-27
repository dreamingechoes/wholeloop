// What one turn of a client is asked for, for the parts that write its prompt and read what it did.

import type { RunContext } from '../build/context.js'
import type { PickedGuide } from '../guides/give.js'
import type { ClientAdapter } from '../install/adapter.js'
import type { Policy } from '../policy/policy.js'
import type { ClientSession } from '../state/events.js'
import type { Correction } from './correction.js'
import type { HeadlessStep } from './guard.js'
import type { RunReview } from './review.js'

/** An answer to a question may change the spec. An approval may not. */
export interface Reply {
  text: string
  id: string
  question: boolean
  /** What it does with the criteria that the spec proposed (#546). */
  proposal?: 'accepted' | 'changes'
}

export interface TurnRequest {
  adapter: ClientAdapter
  /** The client's own default without one. */
  model?: string | null
  session?: ClientSession
  reply?: Reply
  seconds: number
  /** What the turn may spend. It counts as spent when the turn cannot be measured. */
  reserved: { tokens: number; seconds: number }
  /** The refused turn's instructions, or the person's answer, are repeated with the rule. */
  correction?: Correction
  step: Exclude<HeadlessStep, 'pull request'>
  /** The turn reads the committed build instead of making it. */
  review?: RunReview
  /** What the model of an easier level left, for the one that goes on with its build. */
  earlier?: string
  /** What its model reads about how to do the step well (#583). */
  guide?: PickedGuide
  /** Whether the checks have failed often enough to go on with the model of the next level. */
  movesUp?: () => boolean
  policy: Policy
  context: RunContext
}
