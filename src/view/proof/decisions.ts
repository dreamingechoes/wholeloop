// Who decided each step of a change, from the events that recorded it (#685). A record that does not say
// who it was is told as it is, because a reader could take a guess for a signature.
import { grantNamed } from '../../policy/policy.js'
import { lastSeen } from '../../seen/record.js'
import { type Action, seenWords } from '../../seen/words.js'
import type { RunEvent } from '../../state/events.js'
import type { RunState } from '../../state/run-state.js'
import { allowedText } from './allowed.js'
import type { ProofDecision } from './report.js'

type Step = ProofDecision['step']
type Policy = { id: string; evidence: string }
interface Said {
  policy?: Policy | undefined
  by?: 'person' | 'agent' | undefined
  heard?: string | undefined
}

/** What wl does in each step that others see. */
const SEEN: readonly [Step, readonly Action[]][] = [
  ['ready', ['ready', 'draft']],
  ['merge', ['merge']],
  ['release', ['release']],
  ['expose', ['flag']],
]
const UNHEARD = 'Nothing could check that they said it.'

/** The decisions of a change in their order: a person, a policy or nobody known. */
export function decisionsOf(
  {
    root,
    store,
    run,
    events,
  }: {
    root: string
    store: string
    run: RunState
    events: readonly RunEvent[]
  },
  /** What the record does not say. */
  unknown: string[],
): ProofDecision[] {
  const decided = new Map<Step, ProofDecision>()
  const lost = new Set<string>()
  const replaced = (step: Step, id: string) =>
    [...(run.policyDecisions ?? []), ...(run.laterDecisions ?? [])]
      .filter((made) => made.point === step && made.id === id)
      .at(-1)?.replaced
  const add = (
    step: Step,
    at: string,
    given: Said,
    texts: { person: string; settings?: string },
  ) => {
    const { policy, by, heard } = given
    if (policy) {
      const grant = grantNamed(store, root, policy.id)
      if (!grant) lost.add(policy.id)
      const why = replaced(step, policy.id)
      decided.set(step, {
        ...{ step, by: 'policy', at, text: policy.evidence },
        ...(grant ? { allowed: allowedText(grant) } : {}),
        ...(why ? { replaced: why } : {}),
      })
      return
    }
    if (by === 'person')
      decided.set(step, {
        ...{ step, by, at },
        text: heard === 'unknown' ? `${texts.person} ${UNHEARD}` : texts.person,
      })
    else if (by === 'agent')
      decided.set(step, { step, by: 'settings', at, text: texts.settings ?? texts.person })
    else decided.set(step, { step, by: 'not known', at, text: 'Its record does not say who.' })
  }
  for (const event of events) {
    const { at } = event
    if (event.type === 'plan.approved')
      add('spec', at, event, {
        person: 'A person approved what to do and how to prove it.',
        settings: 'The settings of the project let a plan go on without anybody.',
      })
    // Another message on the same commit decides nothing again.
    if (event.type === 'build.committed' && !event.reworded) {
      const asked = event.heard === 'yes' || run.approvals === 'spec-and-result'
      const by = asked ? 'person' : run.approvals ? 'agent' : undefined
      add(
        'result',
        at,
        { policy: event.policy, by },
        {
          person: event.heard
            ? 'A person approved the result before its commit.'
            : 'A person approved the result before its commit, as the settings of the project ask. Nothing checked who gave the command.',
          settings:
            'The settings of the project let a result that passes its checks be committed without anybody.',
        },
      )
    }
    if (
      event.type === 'pr.ready' ||
      (event.type === 'pr.opened' && event.policy?.point === 'ready')
    )
      add('ready', at, event, { person: '' })
    if (event.type === 'policy.integrated') add('integrate', at, event, { person: '' })
    if (event.type === 'policy.merging') add('merge', at, event, { person: '' })
    if (event.type === 'policy.not-merged') decided.delete('merge')
    if (event.type === 'pr.merged' && !run.policyMerge?.commit)
      decided.set('merge', {
        ...{ step: 'merge', by: 'not known', at: event.mergedAt },
        text: 'It was merged on the code host, and the record of wl does not say by whom.',
      })
    if (event.type === 'policy.released') add('release', at, event, { person: '' })
    if (event.type === 'rollout.updated' && event.rollout.decision && (event.policy || event.heard))
      add(
        'expose',
        at,
        { policy: event.policy, by: 'person', heard: event.heard },
        { person: `A person decided to ${event.rollout.decision.decision}.` },
      )
    if (event.type === 'learn.recorded')
      add(
        'learn',
        at,
        { policy: event.policy, by: 'person', heard: event.heard },
        { person: `A person decided to ${event.decision}${event.note ? `: ${event.note}` : '.'}` },
      )
  }
  for (const [step, actions] of SEEN) {
    const made = decided.get(step)
    const seen = actions.flatMap((action) => lastSeen(run, action) ?? [])[0]
    if (made && seen) decided.set(step, { ...made, seen: `${seenWords(seen)}.` })
  }
  for (const id of lost) unknown.push(`What the policy ${id} allowed was not kept.`)
  return [...decided.values()]
}
