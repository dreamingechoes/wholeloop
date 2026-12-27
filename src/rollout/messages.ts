// The drafts that go with a step. They are prepared for the person, and nothing here sends one.
import type { Binding } from '../integrations/bindings.js'
import { ownerOf } from '../plan/initiative.js'
import { draftFor, type releasePlan } from '../release/launch.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'

/** The message for each audience of this step, without those that nobody wants to hear. */
export function messagesFor(
  scope: { root: string; store: string; run: RunState },
  plan: ReturnType<typeof releasePlan>,
  bindings: Binding[],
  percent: number,
) {
  const { root, store, run } = scope
  const runs = run.kind === 'initiative' ? listRuns(store, { repo: root }) : []
  const notes =
    run.launch?.notes ??
    runs.find((slice) => slice.launch?.notes && ownerOf(slice, runs)?.id === run.id)?.launch?.notes
  return plan.launch.flatMap(({ audience, channel, message }) => {
    const target = bindings.find(({ point }) => point === `comms.${audience}`)
    if (target?.channel === 'none') return []
    const hasPercent = (text: string) => text.includes('{percent}')
    const draft =
      draftFor(notes, audience) ?? message ?? plan.spec.sections.get('Goal') ?? plan.spec.title
    const text = `${draft.replaceAll('{flag}', plan.rollout?.flag ?? '').replaceAll('{percent}', String(percent))}${
      hasPercent(draft) ? '' : `\n\n${plan.rollout?.flag ?? 'Flag'} exposure: ${percent}%.`
    }${target?.channel === 'person' && target.source !== channel ? `\n\nChannel: ${target.source}.` : ''}`
    return {
      audience,
      text,
      evidence: 'prepared' as const,
      ...(target?.channel === 'repository-skill' ? { skill: target.source } : {}),
    }
  })
}
