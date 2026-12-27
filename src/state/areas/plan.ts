// The problem, the spec and the decisions about them.

import type { planReviews } from '../../contracts/review.js'
import type { Value } from '../../contracts/schema.js'
import { afterDecision, withCase } from '../opposing-case.js'
import { isUncommittedBuild, type RunState, releaseStarted } from '../run-state.js'
import { type EventOf, heardFrom, type Reducers, seenCase } from './area.js'
import { approveReserved } from './reserved.js'
import { settleSpecAnswers } from './rounds.js'

function argue(
  state: RunState,
  event: EventOf<
    | 'decision.case-started'
    | 'decision.case-point'
    | 'decision.case-settled'
    | 'decision.case-ended'
  >,
) {
  state.cases = withCase(state.cases, event)
}

export const planEvents = {
  'plan.checked'(state, event) {
    if (state.phase !== 'planning') return
    state.planBudget = {
      ...state.planBudget,
      budget: event.budget,
      spent: event.spent,
      ...(event.written === false ? { explored: event.spent } : {}),
    }
  },
  'plan.reviewed'(state, event) {
    const reviews: Value<typeof planReviews> = state.planReviews ?? { used: 0, reviews: [] }
    state.planReviews = reviews
    const { passed, stopped } = event.result
    reviews.reviews.push(event.result)
    delete reviews.stopped
    if (stopped) reviews.stopped = stopped
    // A question for the person takes no round: their answer changes what there is to review.
    if (passed) reviews.used = 0
    else if (!event.result.asked) reviews.used += 1
  },
  'plan.review-extended'(state, event) {
    if (state.planReviews?.gate) {
      state.planReviews.gate.rounds = event.rounds
      delete state.planReviews.stopped
    }
  },
  'decision.case-started': argue,
  'decision.case-point': argue,
  'decision.case-settled': argue,
  'decision.case-ended': argue,
  'frame.decided'(state, event) {
    delete state.ended
    heardFrom(state, event.heard)
    state.frame = { decision: event.decision, note: event.note, ...seenCase(event) }
    if (state.cases) state.cases = afterDecision(state.cases)
    if (event.decision === 'drop') {
      state.phase = 'dropped'
      state.dropReason = event.note
      return 'ended'
    }
    state.phase = event.decision === 'go' ? 'go' : 'on hold'
  },
  'plan.approved'(state, event) {
    delete state.ended
    // A new spec needs fresh proof, but the same build keeps its attempts. Keep a failure
    // so reaching the limit still blocks the run (#174).
    if (isUncommittedBuild(state)) {
      const other = state.specHash !== event.hash || state.reserved?.hash !== event.reserved?.hash
      if (other && state.lastCheck?.passed) state.lastCheck = null
    } else if (!event.successOnly) state.phase = 'approved'
    if (state.specHash !== event.hash) {
      settleSpecAnswers(state, 'spec')
      // Another spec can need checks that the last one did not.
      if (state.specHash) delete state.reservedWritten
    }
    if (state.planReviews) {
      // What was approved ends its rounds, and a later revision has all of them again.
      state.planReviews.used = 0
      delete state.planReviews.stopped
      if (event.accepted) state.planReviews.accepted = { ...event.accepted, at: event.at }
      else delete state.planReviews.accepted
    }
    if (event.criteria) state.criteria = event.criteria
    approveReserved(state, event.reserved)
    state.specHash = event.hash
    state.workType = event.workType ?? state.workType
    state.issue = event.issue === undefined ? state.issue : event.issue
    state.slices = event.slices ?? state.slices
    if (event.difficulty) state.difficulty = event.difficulty
    else delete state.difficulty
    if (event.slices) {
      // Each scope has a rollout of its own, and this one had not started.
      if (event.scopes) delete state.rollout
      if (event.scopes) state.scopes = event.scopes
      else delete state.scopes
    }
    heardFrom(state, event.heard)
    if (event.budget !== undefined)
      state.planBudget = {
        ...state.planBudget,
        budget: event.budget,
        spent: event.spent ?? null,
        writing: event.writing ?? null,
      }
  },
  'plan.published'(state, event) {
    const { destination, item } = event
    // The items of an earlier destination say nothing about this one.
    const now =
      state.publication?.destination === destination
        ? state.publication
        : { destination, issues: [] }
    const known = now.issues.some(({ slice }) => slice === item.slice)
    const issues = known
      ? now.issues.map((other) => (other.slice === item.slice ? item : other))
      : [...now.issues, item]
    state.publication = item.slice ? { ...now, issues } : { ...now, milestone: item }
  },
  'scope.approved'(state, event) {
    if (!releaseStarted(state)) delete state.rollout
    state.slices = event.slices
    if (state.phase === 'planning') state.phase = 'approved'
  },
} satisfies Partial<Reducers>
