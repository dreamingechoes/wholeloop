// What the person did after a step was prepared: a message that they sent, or the change that they applied.

import { stepNumbers } from '../plan/rollout-steps.js'
import { flagSeen, record as keepSeen } from '../seen/record.js'
import { CliError, EXIT } from '../shared/errors.js'
import { readExposure } from './exposure.js'
import { finish, type Rolling } from './rolling.js'
import { rolloutDue } from './state.js'

/** Keep where a prepared message was sent. */
export function recordSent(rolling: Rolling, audience: string) {
  const { state, plan, note } = rolling
  const action = state.pending ?? state.steps.at(-1)
  const activity = action?.id ?? 'release'
  const known =
    action?.messages.some((message) => message.audience === audience) ??
    plan.launch.some((item) => item.audience === audience)
  if (!known || !note)
    throw new CliError(
      `No prepared message for ${audience}.`,
      EXIT.refused,
      'choose an audience from the release or rollout drafts.',
    )
  const sent = { activity, audience, note, evidence: 'declared by the person' as const }
  return finish(rolling, {
    ...state,
    sent: [
      ...state.sent.filter((item) => item.activity !== activity || item.audience !== audience),
      sent,
    ],
  })
}

/** Read the flag back after the person applied the prepared change. Only what was read advances it. */
export async function applyChange(rolling: Rolling) {
  const { io, state, context, rollout, history, binding, declared } = rolling
  const { root, store, run } = context
  const pending = state.pending
  if (!pending)
    throw new CliError(
      'No rollout change is prepared.',
      EXIT.refused,
      `run wl rollout ${run.slug} first.`,
    )
  const exposure = await readExposure(
    context,
    binding,
    history,
    io,
    pending.id,
    declared ?? undefined,
  )
  if (exposure.percent !== pending.percent)
    throw new CliError(
      `The prepared step needs ${pending.percent}%, and the read-back was ${exposure.percent === null ? 'unavailable' : `${exposure.percent}%`}.`,
      EXIT.refused,
      exposure.channel === 'person'
        ? `ask the person to confirm the flag setting, then run wl rollout ${run.slug} --applied --exposure <percent>.`
        : `confirm the flag setting and run wl rollout ${run.slug} --applied again.`,
    )
  const steps = [
    ...state.steps,
    {
      id: pending.id,
      step: pending.step,
      decision: pending.decision,
      ...(pending.correction ? { correction: pending.correction } : {}),
      at: new Date().toISOString(),
      note: pending.note,
      exposure,
      messages: pending.messages,
      ...(pending.policy ? { policy: pending.policy } : {}),
      ...(pending.numbers ? { numbers: pending.numbers } : {}),
    },
  ]
  const step = pending.step
  const next = { ...state, exposure, pending: null, step, steps, criteria: [] }
  const ended = finish(rolling, {
    ...next,
    due: rolloutDue(next, stepNumbers(rollout, exposure.percent).next),
  })
  keepSeen(
    { root, store, run: run.id },
    flagSeen(
      pending.percent,
      exposure.channel === 'person'
        ? { result: 'not seen', reason: 'a person said it, and nothing read the flag' }
        : { result: 'seen' },
    ),
  )
  return ended
}
