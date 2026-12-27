// The pull request of a run, as wl opened it and as the host answered.
import type { Reducers } from './area.js'

export const pullRequestEvents = {
  'pr.ready'(state) {
    state.ready = true
  },
  'pr.observed'(state, event) {
    state.prObservation = event.observation
  },
  'pr.followUp'(state, event) {
    state.hostFeedback = event.feedback
    state.followUps = (state.followUps ?? 0) + 1
    if (event.feedback.waiting) state.waitingComments = event.feedback.waiting
  },
  'pr.updated'(state, event) {
    if (state.pr) state.pr.head = event.commit
    state.phase = 'in review'
  },
  'pr.closed'(state) {
    state.phase = 'closed'
  },
  'pr.merged'(state, event) {
    delete state.unrehearsed
    // Older merges only record their result. Use the published head, not a local follow-up.
    const head = event.head ?? state.pr?.head
    state.merge = {
      commit: event.commit,
      at: event.mergedAt,
      ...(event.confirmed === undefined ? {} : { confirmed: event.confirmed }),
      ...(head ? { head } : {}),
    }
    state.phase = 'released'
  },
  'pr.opened'(state, event) {
    state.pr = {
      url: event.url,
      number: event.number,
      ...(state.commit ? { head: state.commit } : {}),
    }
    state.phase = 'in review'
    if (event.policy?.point === 'ready') state.ready = true
  },
} satisfies Partial<Reducers>
