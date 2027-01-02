// The events that can be lost in a power cut, because the next command looks or works again (#798). Every other
// one is on the disk before its command goes on, and so is a new one that nobody put here.
import type { RunEvent } from './events.js'

/** What was seen, measured or tried. Losing the last of them costs only a repetition. */
const REPEATABLE: ReadonlySet<RunEvent['type']> = new Set<RunEvent['type']>([
  // The checks and the setup of a build, which run again.
  ...(['branch.checked', 'check.baseline', 'check.recorded', 'check.unable'] as const),
  ...(['check.unsettled', 'build.noted', 'build.preparation-cleared', 'build.preparing'] as const),
  ...(['build.reviewed', 'build.settings-requested', 'build.setup', 'build.unreproduced'] as const),
  ...(['build.updating', 'decision.case-ended', 'decision.case-point'] as const),
  ...(['decision.case-settled', 'decision.case-started', 'plan.checked'] as const),
  ...(['plan.publication-shown', 'plan.reviewed', 'reserved.written'] as const),
  // The turns. What one used is read again from the records of its client.
  ...(['headless.client', 'headless.conversation', 'headless.ended', 'headless.turn'] as const),
  ...(['headless.interrupted', 'headless.moved-up', 'headless.refused'] as const),
  ...(['headless.reviewed', 'headless.started', 'headless.stopped'] as const),
  ...(['headless.turn-started', 'guide.given', 'step.forecast'] as const),
  // A research, which can be asked again.
  ...(['discover.angle', 'discover.angle-asked', 'discover.angle-found'] as const),
  ...(['discover.angle-looked', 'discover.angle-read', 'discover.angle-reading'] as const),
  ...(['discover.angle-turn', 'discover.asked', 'discover.checked', 'discover.finished'] as const),
  ...(['discover.result', 'discover.started', 'discover.verified', 'discover.verifying'] as const),
  ...(['frame.started'] as const),
  // What the factory saw and where it was.
  ...(['factory.answer-refused', 'factory.escalated', 'factory.passed', 'factory.paused'] as const),
  ...(['factory.resumed', 'factory.seen', 'factory.stopped', 'factory.unpaused'] as const),
  ...(['factory.watch-ended', 'factory.watch-started', 'factory.worktree'] as const),
  ...(['policy.merge-checked', 'policy.merge-over', 'pr.observed', 'rehearse.refused'] as const),
  // What was read from other services.
  ...(['errors.known', 'errors.read', 'goal.checked', 'goal.read', 'goal.unmeasured'] as const),
  ...(['integration.tool-requested', 'learn.board-shown', 'learn.checked'] as const),
  ...(['learn.checkpoint', 'metric.read', 'metric.tool-read', 'outcome.started'] as const),
  ...(['outcome.updated', 'outcome.written', 'release.deployment-pending'] as const),
  ...(['release.deployment-settled', 'release.launch', 'success.before-change'] as const),
  ...(['success.rehearsed'] as const),
])

/** Whether its command can go on before the disk has it. */
export const canRepeat = (type: RunEvent['type']): boolean => REPEATABLE.has(type)
