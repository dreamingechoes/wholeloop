// The release of a change, its rollout, and the end of a run.
import { heardFrom, type Reducers } from './area.js'

export const releaseEvents = {
  'outcome.updated'(state, event) {
    if (state.outside)
      state.outside = {
        ...state.outside,
        purpose: event.purpose,
        ...(event.rollout ? { rollout: event.rollout } : {}),
      }
  },
  'outcome.written'(state, event) {
    heardFrom(state, event.heard)
    if (state.outside) state.outside = { ...state.outside, hash: event.hash }
  },
  'run.done'(state, event) {
    state.ended = { at: event.at, ...(event.note ? { note: event.note } : {}) }
  },
  'run.dropped'(state, event) {
    // A build already in flight can finish a command after the drop. The drop is final;
    // the events stay in the log, but they cannot put that run back in progress (#177).
    // Following a change that wl did not build can stop, and the change stays where it is.
    if (state.merge && !state.outside) return
    state.phase = 'dropped'
    state.dropReason = event.reason
    // The turn that ends an attempt of a goal goes on after it.
    return state.goalOf ? undefined : 'ended'
  },
  'release.launch'(state, event) {
    state.launch = event.launch
  },
  'release.deployment-pending'(state) {
    state.deploymentPending = true
  },
  'release.deployment-settled'(state) {
    delete state.deploymentPending
  },
  'learn.checked'(state) {
    delete state.deploymentPending
  },
  'rollout.updated'(state, event) {
    heardFrom(state, event.heard)
    state.rollout = event.rollout
    if (event.decisionState)
      state.decisionState = { ...state.decisionState, rollout: event.decisionState }
  },
  'notes.retired'(state, event) {
    state.notesRetired = event.reason
  },
} satisfies Partial<Reducers>
