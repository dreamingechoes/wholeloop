// The rounds of a review, which the plan, the build and the person can each start again.
import type { RunState } from '../run-state.js'

/** The phase whose findings the build has to correct: acceptance while it is open, and the review otherwise. */
export function pendingGate(state: Pick<RunState, 'gate'>) {
  const qa = state.gate?.qa
  return qa?.used && qa.accepted?.review !== qa.reviews.at(-1)?.review && !qa.reviews.at(-1)?.passed
    ? qa
    : state.gate
}

/**
 * The phase that more rounds go to. Acceptance can need one after it passed, when a correction of the
 * review changed the files and its rounds were already used.
 */
export function extendedGate(state: Pick<RunState, 'gate' | 'lastCheck'>) {
  const qa = state.gate?.qa
  if (!qa) return state.gate
  const seen = qa.accepted?.tree ?? qa.reviews.at(-1)?.tree
  const again = state.lastCheck?.passed && seen !== state.lastCheck.tree
  return qa.used >= qa.rounds && again ? qa : pendingGate(state)
}

/** Another series of rounds. What the review said stays, because later ones read only what changed. */
export function restartRounds(state: RunState) {
  if (!state.gate) return
  if (state.gate.qa) {
    const qa = state.gate.qa
    qa.used = 0
    delete qa.stopped
    delete qa.accepted
    qa.reviews = []
  }
  state.gate.used = 0
  delete state.gate.stopped
}

/** The findings that waited for another spec, or for the words of the person, are the build's again. */
export function settleSpecAnswers(state: RunState, by: 'spec' | 'person') {
  const gate = pendingGate(state)
  const last = gate?.used ? gate.reviews.at(-1) : undefined
  if (!gate || !last?.answers.some(({ spec }) => spec)) return
  // With an answer left the review would come first, and the build has not read those words yet.
  last.answers = by === 'person' ? [] : last.answers.filter(({ spec }) => !spec)
  // Another spec has its own rounds. The last one stays, because the build still has to correct it.
  if (by === 'spec') gate.used = 1
}

/** The last review has nothing pending. An earlier one stays as it was. */
export function closeFollowUp(state: RunState) {
  const review = state.modelReviews?.at(-1)
  if (review?.followUp === 'open') review.followUp = 'done'
}
