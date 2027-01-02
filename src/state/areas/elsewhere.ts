// Events that change nothing in the state of a run. Whoever needs one reads it from the record itself. They
// are named here so that a new type of event is never left out by accident.
import type { EventType } from '../events.js'

const ELSEWHERE = [
  // The first event of a run is read before the others, by the area of the start.
  'plan.started',
  'discover.started',
  'frame.started',
  'goal.started',
  'outcome.started',
  'scope.started',
  // A goal has a state of its own.
  'goal.agreed',
  'goal.checked',
  'goal.continued',
  'goal.ended',
  'goal.read',
  // What the factory did around the run.
  'factory.answer-refused',
  'factory.answered',
  'factory.escalated',
  'factory.notified',
  'factory.passed',
  'factory.paused',
  'factory.resumed',
  'factory.unpaused',
  'factory.watch-ended',
  'factory.watch-started',
  // What a turn, a tool or a command left for the ones that look for it.
  'build.settings-requested',
  'build.setup',
  'discover.angle-asked',
  'discover.asked',
  'errors.read',
  'headless.client',
  'headless.conversation',
  'headless.ended',
  'headless.refused',
  'integration.prepared',
  'integration.tool-requested',
  'learn.board-shown',
  'metric.defined',
  'metric.tool-defined',
  'plan.publication-shown',
  'policy.revert-merging',
  'pr.body-updated',
  'step.forecast',
  'success.before-change',
  // Its policy is kept for every type of event that has one.
  'policy.released',
] as const satisfies readonly EventType[]

export const elsewhereEvents = Object.fromEntries(ELSEWHERE.map((type) => [type, () => {}])) as {
  [T in (typeof ELSEWHERE)[number]]: () => void
}
