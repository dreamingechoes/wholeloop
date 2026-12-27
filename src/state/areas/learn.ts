// What was measured after a change, and what was decided about it.

import { afterDecision } from '../opposing-case.js'
import { heardFrom, type Reducers, seenCase } from './area.js'

export const learnEvents = {
  'rehearse.refused'(state, event) {
    state.unrehearsed = event.reason
  },
  'success.rehearsed'(state) {
    delete state.unrehearsed
  },
  'learn.slice-completed'(state) {
    delete state.deploymentPending
    state.phase = 'learned'
  },
  'metric.read'(state, event) {
    state.metrics = [
      ...(state.metrics ?? []).filter(({ metric }) => metric !== event.report.metric),
      event.report,
    ]
    if (state.toolMetrics)
      state.toolMetrics = state.toolMetrics.filter(({ metric }) => metric !== event.report.metric)
  },
  'metric.tool-read'(state, event) {
    state.toolMetrics = [
      ...(state.toolMetrics ?? []).filter(({ metric }) => metric !== event.report.metric),
      event.report,
    ]
    if (state.metrics)
      state.metrics = state.metrics.filter(({ metric }) => metric !== event.report.metric)
  },
  'criterion.confirmed'(state, event) {
    state.confirmations = [
      ...(state.confirmations ?? []).filter(
        ({ criterion }) => criterion !== event.confirmation.criterion,
      ),
      event.confirmation,
    ]
  },
  'learn.flag-removal'(state, event) {
    state.flagRemoval = event.followUp
  },
  'learn.board'(state, event) {
    const { destination, evidence, url, file, content, at } = event
    heardFrom(state, event.heard)
    // Text for somebody else to use leaves the board as it was until they say that it is done.
    state.board =
      evidence === 'prepared'
        ? { destination, ...state.board, prepared: { file: file ?? '', content } }
        : { destination, ...(url ? { url } : {}), evidence, at, content }
  },
  'errors.known'(state, event) {
    heardFrom(state, event.heard)
    state.knownErrors = [
      ...(state.knownErrors ?? []).filter(({ id }) => id !== event.error.id),
      event.error,
    ]
  },
  'learn.checkpoint'(state, event) {
    delete state.deploymentPending
    if (event.checkpoint.decision && state.cases) state.cases = afterDecision(state.cases)
    if (event.decisionState)
      state.decisionState = { ...state.decisionState, checkpoint: event.decisionState }
    state.checkpoints = {
      next: null,
      waitingForExposure: false,
      history: [
        ...(state.checkpoints?.history ?? []).filter(
          ({ anchor, day }) => anchor !== event.checkpoint.anchor || day !== event.checkpoint.day,
        ),
        event.checkpoint,
      ],
    }
  },
  'learn.recorded'(state, event) {
    delete state.deploymentPending
    if (event.decisionState)
      state.decisionState = { ...state.decisionState, learn: event.decisionState }
    if (event.impact) state.impact = event.impact
    heardFrom(state, event.heard)
    // The person can always change it, and the record keeps both.
    if (!event.policy && state.laterDecisions)
      state.laterDecisions = state.laterDecisions.map((made) =>
        made.point === 'learn' && !made.replaced
          ? { ...made, replaced: `${event.decision}${event.note ? `: ${event.note}` : ''}` }
          : made,
      )
    if (state.learned?.decision !== event.decision) delete state.nextTask
    state.learned = {
      ...{ decision: event.decision, note: event.note ?? null, ...seenCase(event) },
      ...(event.policy ? { policy: event.policy.id } : {}),
    }
    if (state.cases) state.cases = afterDecision(state.cases)
    state.phase = 'learned'
  },
  'learn.next-task'(state, event) {
    state.nextTask = { ...event.task, at: event.at }
  },
} satisfies Partial<Reducers>
