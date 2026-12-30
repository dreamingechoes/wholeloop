// What a build did: where it works, what it committed and what brought it back.

import type { RunState } from '../run-state.js'
import { type EventOf, heardFrom, type Reducers } from './area.js'
import { closeFollowUp, restartRounds } from './rounds.js'

function ownBranch(state: RunState, event: EventOf<'branch.started' | 'branch.checked'>) {
  state.base = event.base
  state.commit = event.commit
  state.issue = event.issue ?? state.issue
  if (event.type === 'branch.started') state.branch = event.branch
  state.outside = {
    ...state.outside,
    branch: { name: state.branch ?? '', checks: event.checks },
  }
  state.phase = state.pr?.head === event.commit ? 'in review' : 'committed'
}

export const buildEvents = {
  'branch.started': ownBranch,
  'branch.checked': ownBranch,
  'build.preparing'(state, event) {
    delete state.ended
    state.preparing = {
      branch: event.branch,
      worktree: event.worktree,
      base: event.base,
      ...(event.pid === undefined ? {} : { pid: event.pid }),
    }
  },
  'build.preparation-cleared'(state) {
    delete state.preparing
  },
  'build.settings-decided'(state, event) {
    state.settingsDecision = event.settings
    heardFrom(state, event.heard)
  },
  'build.started'(state, event) {
    delete state.ended
    delete state.planningWorktree
    delete state.preparing
    state.buildStartedAt = event.at
    state.branch = event.branch
    state.base = event.base
    // A build that resumes keeps the checks it began with.
    if (event.checks) state.startChecks ??= event.checks
    state.worktree = event.worktree ?? state.worktree
    state.limit = event.limit
    state.approvals = event.approvals ?? state.approvals
    state.verify = event.verify ?? state.verify
    if (event.gate && !state.gate) {
      const { qa, ...gate } = event.gate
      state.gate = {
        ...gate,
        used: 0,
        reviews: [],
        ...(qa
          ? { qa: { ...qa, minimum: 1, angles: [], from: gate.from, used: 0, reviews: [] } }
          : {}),
      }
    }
    if (event.setupCommit) state.setupCommits.push(event.setupCommit)
    state.phase = 'building'
  },
  'build.committed'(state, event) {
    delete state.hostFeedback
    closeFollowUp(state)
    // A reworded commit replaces the one it rewords; any other is one more build commit.
    if (event.reworded && state.commit)
      state.buildCommits = state.buildCommits.map((sha) =>
        sha === state.commit ? event.commit : sha,
      )
    else state.buildCommits.push(event.commit)
    state.commit = event.commit
    state.committedTree = event.tree ?? null
    // It was committed like that, and a later check cannot take it back.
    if (state.again && state.lastCheck) state.lastCheck.after = state.again
    delete state.again
    state.merging = null
    state.why = event.why ?? state.why
    // A reworded commit keeps the build in review if a pull request is already open.
    // A follow-up can end without a change, and then its pull request is still the same one.
    if (!event.reworded) state.phase = state.pr?.head === event.commit ? 'in review' : 'committed'
  },
  'build.updating'(state, event) {
    state.merging = { base: event.base, conflicts: event.conflicts }
    // From here on, what the base brought is not part of the change.
    if (state.gate) state.gate.base = event.base
  },
  'build.reopened'(state, event) {
    delete state.ready
    // Read before the phase changes: only a build waiting on its review reopens for it.
    if (state.phase === 'committed' && !state.pr) {
      const review = state.modelReviews?.at(-1)
      if (review?.findings.length && !review.followUp && review.tree === state.committedTree)
        review.followUp = 'open'
    }
    state.phase = 'building'
    restartRounds(state)
    state.followUp += 1
    if (event.update) state.updates += 1
    state.attempts = 0
    state.lastCheck = null
    delete state.again
    delete state.unsettled
    state.limit = event.limit ?? state.limit
  },
  'build.unreproduced'(state, event) {
    state.unreproduced = event.found
  },
  'build.noted'(state, event) {
    state.notes.push(event.note)
  },
} satisfies Partial<Reducers>
