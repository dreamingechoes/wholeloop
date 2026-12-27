// The reviews of a build and what was answered to them.

import { heardFrom, type Reducers } from './area.js'
import { closeFollowUp, restartRounds, settleSpecAnswers } from './rounds.js'

export const reviewEvents = {
  'policy.reviewed'(state, event) {
    state.review = event.review
  },
  'headless.reviewed'(state, event) {
    state.modelReviews = [
      ...(state.modelReviews ?? []),
      {
        id: event.review,
        commit: event.commit,
        tree: event.tree,
        findings: event.findings,
        ...(event.scores ? { scores: event.scores } : {}),
        answers: [],
      },
    ]
    delete state.headless?.current
  },
  'build.reviewed'(state, event) {
    const { gate } = state
    if (!gate) return
    const { stopped, passed } = event.result
    gate.reviews.push({ ...event.result, answers: [] })
    delete gate.stopped
    if (stopped) gate.stopped = stopped
    // After one that passed, a new change has all its rounds again.
    gate.used = passed ? 0 : gate.used + 1
    // The attempts are for making the checks pass, and a correction starts that again.
    if (!passed) state.attempts = 0
  },
  'review.extended'(state, event) {
    if (state.gate) {
      state.gate.rounds = event.rounds
      delete state.gate.stopped
    }
  },
  'review.accepted'(state, event) {
    heardFrom(state, event.heard)
    if (state.gate) {
      state.gate.accepted = { ...event.accepted, at: event.at }
      restartRounds(state)
    }
  },
  'build.answered'(state, event) {
    // Rounds in use mean that this review holds the build. Later, answers are for its follow-up.
    const review = state.gate?.used ? state.gate.reviews.at(-1) : state.modelReviews?.at(-1)
    if (review)
      review.answers = [
        ...review.answers.filter(({ finding }) => finding !== event.finding),
        {
          finding: event.finding,
          reason: event.reason,
          ...(event.spec ? { spec: event.spec } : {}),
        },
      ].sort((a, b) => a.finding - b.finding)
  },
  'build.replanned'(state, event) {
    state.replanned = event.replanned
    // Nothing is approved until the plan is again, so no command builds or commits meanwhile.
    state.specHash = null
  },
  'headless.replied'(state) {
    settleSpecAnswers(state, 'person')
    delete state.unreproduced
  },
  'build.kept'(state) {
    closeFollowUp(state)
    state.phase = 'committed'
  },
} satisfies Partial<Reducers>
