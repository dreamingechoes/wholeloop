// What the checks of a build said, and what the goal of the run measured.

import type { Reducers } from './area.js'
import { tellReserved } from './reserved.js'

export const checkEvents = {
  'check.unable'(state, event) {
    delete state.unsettled
    state.unable = event.checks
  },
  'check.unsettled'(state, event) {
    delete state.unable
    state.unsettled = event.files
  },
  'check.recorded'(state, event) {
    delete state.unreproduced
    delete state.unable
    delete state.unsettled
    delete state.unmeasured
    // It takes the place of the one that has the same number.
    if (state.again && state.history.at(-1)?.attempt === event.attempt) state.history.pop()
    delete state.again
    if (event.passed && event.after && !event.rewrites) state.again = event.after
    state.attempts = Math.max(state.attempts, event.attempt)
    state.lastCheck = {
      attempt: event.attempt,
      passed: event.passed,
      tree: event.tree,
      ...(event.after && !state.again ? { after: event.after } : {}),
      ...(event.rewrites?.length ? { rewrites: event.rewrites } : {}),
      ...(event.ignored ? { ignored: event.ignored } : {}),
      checks: event.checks,
      criteria: event.criteria ?? null,
      ...(event.sensitivityProblem ? { sensitivityProblem: event.sensitivityProblem } : {}),
      ...(event.checksChanged ? { checksChanged: event.checksChanged } : {}),
      ...(event.altered ? { altered: event.altered } : {}),
      ...(event.goal ? { goal: event.goal } : {}),
      ...(event.reserved ? { reserved: event.reserved } : {}),
    }
    if (event.reserved && state.reserved) tellReserved(state.reserved, event.reserved.failed)
    state.history.push({
      ...(event.reserved?.failed.length ? { reserved: event.reserved.failed } : {}),
      followUp: state.followUp,
      attempt: event.attempt,
      passed: event.passed,
      failing: [
        ...(event.sensitivityProblem ? ['test sensitivity'] : []),
        ...event.checks.filter((check) => !check.passed).map((check) => check.name),
        ...(event.criteria ?? []).flatMap((criterion, index) =>
          criterion.status === 'failed' ? [`criterion ${index + 1}`] : [],
        ),
        ...(event.reserved?.failed.length ? ['reserved checks'] : []),
        ...(event.ignored?.needed ? ['files that Git ignores'] : []),
        ...(event.goal && event.goal.result !== 'gain' ? ['no gain for its goal'] : []),
      ],
      failedEvidence: [
        ...(event.sensitivityProblem ? [event.sensitivityProblem] : []),
        ...(event.criteria ?? [])
          .filter((criterion) => criterion.status === 'failed')
          .map((criterion) => criterion.evidence),
      ],
    })
  },
  'goal.unmeasured'(state, event) {
    state.unmeasured = event.unmeasured
  },
  'goal.allowed'(state, event) {
    state.goalAllowed = [...(state.goalAllowed ?? []), ...event.ids]
    delete state.unmeasured
  },
  'check.baseline'(state, event) {
    state.baseline = {
      at: event.checkedAt ?? event.at,
      commit: event.commit,
      tree: event.tree,
      passed: event.passed,
      checks: event.checks,
      ...(event.variables ? { variables: event.variables } : {}),
    }
  },
} satisfies Partial<Reducers>
