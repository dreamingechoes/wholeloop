// One call of wl rollout while it is going on: what it read, what the person said, and the few ways that it
// ends. Each of them records the rollout before it shows it.

import { BOARD_NOTES, boardNotes, boardStandingOf } from '../board/standing.js'
import type { loadRun } from '../build/context.js'
import type { resolveBindings } from '../integrations/bindings.js'
import { preparationLines, repositoryHandoffs } from '../integrations/repository-skill.js'
import {
  decisionFingerprint,
  observationChange,
  rolloutObservation,
} from '../person/decision-state.js'
import type { heardReply, requireReply } from '../person/heard.js'
import type { inputState } from '../person/reply-inputs.js'
import { type ErrorView, errorObservation } from '../product-errors/read.js'
import { errorsForDecision } from '../product-errors/shown.js'
import type { releasePlan } from '../release/launch.js'
import { writeReleaseSection } from '../release/sections.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { appendEvent, newRunId, readRun } from '../state/store.js'
import { flagChange } from './exposure.js'
import { messagesFor } from './messages.js'
import { ROLLOUT_NOTES, rolloutNotes } from './notes.js'
import { response } from './response.js'
import type { PendingRollout, RolloutState } from './state.js'

export const DECISIONS = ['widen', 'hold', 'rollback', 'adopt', 'restore'] as const
export type Decision = (typeof DECISIONS)[number]

export interface Rolling {
  io: Io
  json?: boolean
  context: ReturnType<typeof loadRun>
  plan: ReturnType<typeof releasePlan>
  rollout: NonNullable<ReturnType<typeof releasePlan>['rollout']>
  history: ReturnType<typeof readRun>
  bindings: ReturnType<typeof resolveBindings>
  binding: ReturnType<typeof resolveBindings>[number] | undefined
  /** The rollout as it was recorded, without what this call already ended. */
  state: RolloutState
  decision?: Decision
  note?: string
  /** The exposure that the person gave. */
  declared: number | null
  heard: ReturnType<typeof requireReply>['heard'] | undefined
  reply: ReturnType<typeof heardReply>
  /** The period that the readings of this step belong to. */
  period: string
  /** What the person had seen when they decided. */
  evidence: ReturnType<typeof rolloutObservation>
  readInputs: ReturnType<typeof inputState>
  errors: ErrorView | null
}

/** Keep the rollout, unless another call changed it meanwhile. */
export function record(rolling: Rolling, next: RolloutState, decided = false) {
  const {
    context: { root, store, run },
    history,
    heard,
    reply,
    evidence,
    errors,
    readInputs,
    plan,
  } = rolling
  const current = readRun(store, run.id).filter(({ type }) => type === 'rollout.updated').length
  if (current !== history.filter(({ type }) => type === 'rollout.updated').length)
    throw new CliError(
      'The recorded rollout changed while reading it.',
      EXIT.refused,
      `run wl rollout ${run.slug} again.`,
    )
  appendEvent(store, run.id, root, {
    type: 'rollout.updated',
    rollout: next,
    ...(decided && heard
      ? {
          heard,
          decisionState: decisionFingerprint([...evidence, ...errorObservation(errors)]),
          ...(reply ? { replyAt: reply.at } : {}),
        }
      : readInputs),
  })
  writeReleaseSection(store, run.id, plan.spec.title || run.slug, ROLLOUT_NOTES, rolloutNotes(next))
  writeReleaseSection(store, run.id, run.slug, BOARD_NOTES, boardNotes(run.board))
}

/** Print it with what the skills of the repository have to prepare. */
export function show(rolling: Rolling, next: RolloutState) {
  const { io, json, context, decision, errors } = rolling
  const { run } = context
  const action = next.pending ?? next.steps.at(-1)
  const handoffs = action
    ? repositoryHandoffs(
        context,
        action.messages.map(({ audience }) => `comms.${audience}`),
        io.env,
        action.id,
      )
    : []
  return response(
    io,
    run.slug,
    run.id,
    next,
    json,
    undefined,
    handoffs,
    json ? [] : handoffs.flatMap((handoff) => preparationLines(context, handoff)),
    // A step that was applied a moment ago already puts the board behind.
    boardStandingOf({ ...context, run: { ...run, rollout: next } }),
    // After a decision the person knows them, and the next action is the one to read.
    decision && !errors?.unseen.length ? null : errors,
  )
}

/** Record how the rollout is and then print it. */
export function finish(rolling: Rolling, next: RolloutState) {
  record(rolling, next, Boolean(rolling.heard))
  return show(rolling, next)
}

/** Refuse a decision that was made with another state in front, and keep the one of now. */
export function verifyReading(
  rolling: Rolling,
  seen: RolloutState,
  adjusted?: ReturnType<typeof rolloutObservation>,
) {
  const {
    context: { run },
    heard,
    evidence,
  } = rolling
  const observed = rolloutObservation(seen)
  const changed = run.rollout && observationChange(evidence, adjusted ?? observed)
  if (heard === 'yes' && changed) {
    record(rolling, seen)
    throw new CliError(
      `The state changed: ${changed}.`,
      EXIT.refused,
      `show the updated rollout to the person and ask for their decision before running wl rollout ${run.slug} again.`,
    )
  }
  rolling.evidence = observed
}

/** Going back to 0% never waits for a tracker, and holding or widening can depend on what it saw. */
export async function seeErrors(rolling: Rolling) {
  const { context, io, period, heard, reply } = rolling
  rolling.errors = await errorsForDecision(
    context,
    { env: io.env, period },
    { heard, reply, show: `wl rollout ${context.run.slug}` },
  )
}

/** Prepare the change of the flag and the messages that go with it. The person applies it. */
export function prepare(
  rolling: Rolling,
  current: RolloutState,
  action: PendingRollout['decision'],
  why: string,
  percent: number,
  step: number | null,
  correction?: 'restore',
) {
  const { context, plan, rollout, binding, bindings } = rolling
  const pending: PendingRollout = {
    id: newRunId('rollout'),
    step,
    decision: action,
    note: why,
    percent,
    change: flagChange(
      ...([rollout.flag, percent, binding] as const),
      current.exposure.percent ?? current.steps.at(-1)?.exposure.percent ?? 0,
    ),
    messages: correction ? [] : messagesFor(context, plan, bindings, percent),
    ...(correction ? { correction } : {}),
    evidence: 'prepared',
  }
  return finish(rolling, {
    ...current,
    due: 'apply',
    pending,
    decision: { decision: action, note: why, ...(correction ? { correction } : {}) },
  })
}
