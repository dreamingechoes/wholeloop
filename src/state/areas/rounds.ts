// The rounds of a review, which the plan, the build and the person can each start again.
import type { RunState } from '../run-state.js'

/** Another series of rounds. What earlier ones said stays, because later ones read only what changed. */
export function restartRounds(state: RunState) {
  if (!state.gate) return
  state.gate.used = 0
  delete state.gate.stopped
}

/** The findings that waited for another spec, or for the words of the person, are the build's again. */
export function settleSpecAnswers(state: RunState, by: 'spec' | 'person') {
  const last = state.gate?.used ? state.gate.reviews.at(-1) : undefined
  if (!state.gate || !last?.answers.some(({ spec }) => spec)) return
  // With an answer left the review would come first, and the build has not read those words yet.
  last.answers = by === 'person' ? [] : last.answers.filter(({ spec }) => !spec)
  // Another spec has its own rounds. The last one stays, because the build still has to correct it.
  if (by === 'spec') state.gate.used = 1
}

/** The last review has nothing pending. An earlier one stays as it was. */
export function closeFollowUp(state: RunState) {
  const review = state.modelReviews?.at(-1)
  if (review?.followUp === 'open') review.followUp = 'done'
}
