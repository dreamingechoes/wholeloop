// Where a piece of work is among the five phases, read from what its record has and not from its last
// phase alone, so that dropped work still says how far it went (#600).
import { countsText } from '../discover/brief.js'
import { checkpointStanding } from '../learn/checkpoints.js'
import { initiativeComplete, sliceRuns } from '../plan/initiative.js'
import { rolloutLine } from '../rollout/state.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import type { Group } from '../status/attention.js'
import type { ViewPhase } from './report.js'

type Phase = Omit<ViewPhase, 'name'>
const PHASES = ['Discover', 'Define', 'Build', 'Release', 'Learn'] as const

const phase = (state: Phase['state'], text = ''): Phase => ({ state, text })
const done = (text: string) => phase('done', text)
const current = (text: string) => phase('current', text)
const NOT_YET = phase('not yet')
const amount = (value: number, one: string, many = `${one}s`) =>
  `${value} ${value === 1 ? one : many}`

interface PhaseInput {
  run: RunState
  /** All the work of the same project. */
  runs: readonly RunState[]
  events: readonly RunEvent[]
  group: Group
  /** Only the decision of the person is left. */
  decisionDue: boolean
  hasSuccess: boolean
}

function discover({ run, runs }: PhaseInput): Phase {
  if (run.kind === 'question')
    return run.phase === 'researching'
      ? current('Research in progress')
      : run.phase === 'dropped' && !run.research?.found
        ? NOT_YET
        : done(run.research?.found ? countsText(run.research.found) : 'Brief ready')
  if (run.kind === 'problem')
    return run.frame
      ? run.frame.decision === 'hold'
        ? current('Problem on hold')
        : done(`Problem framed, decided ${run.frame.decision}`)
      : current('Problem being framed')
  if (run.outside) return phase('not seen', 'Not seen by wl')
  const whole = runs.find(({ id }) => id === run.partOf?.run || id === run.scopeOf?.run)
  const from = run.from ?? whole?.from
  if (from) return done(`From ${from.slug}`)
  if (run.after) return done(`From what ${run.after.slug} taught`)
  return phase('not needed', 'Not needed')
}

/** Who approved, as the event says it. Earlier versions did not. */
function approval(events: readonly RunEvent[]): string {
  const last = events.filter((event) => event.type === 'plan.approved').at(-1)
  if (last?.type !== 'plan.approved') return ''
  if (last.policy) return ' by the policy'
  return last.by === 'agent' ? ' by the agent' : last.by === 'person' ? ' by you' : ''
}

function define({ run, runs, events }: PhaseInput): Phase {
  if (run.kind === 'question' || run.kind === 'problem') {
    const plans = runs.filter(({ from, partOf }) => from?.run === run.id && !partOf)
    if (plans.length) return done(`Went on as ${plans.map(({ slug }) => slug).join(', ')}`)
    if (run.ended) return phase('not needed', 'Ended here')
    return run.phase === 'go' ? current('Ready to plan') : NOT_YET
  }
  if (run.outside)
    return run.outside.hash
      ? done('Agreed what to measure')
      : phase('not seen', 'No criteria recorded')
  const text = run.kind === 'initiative' ? 'PRD' : 'Spec'
  // A scope is approved with its initiative, and a spec that is written again keeps its last hash.
  if (run.scopeOf && run.slices) return done(`Approved with ${run.scopeOf.slug}`)
  if (run.phase === 'planning' || run.specHash === null) return current(`${text} in progress`)
  return done(`${text} approved${approval(events)}`)
}

function build({ run, runs }: PhaseInput): Phase {
  if (run.kind === 'initiative') {
    const slices = sliceRuns(run, runs)
    const merged = slices.filter(({ run }) => run?.merge).length
    const left = slices.filter(({ run }) => run?.phase === 'dropped').length
    const text = `${merged} of ${amount(slices.length, 'slice')} merged${left ? `, ${left} dropped` : ''}`
    return initiativeComplete(run, runs) ? done(text) : current(text)
  }
  const { outside, lastCheck, merge } = run
  if (outside?.branch) {
    const checks = amount(outside.branch.checks.length, 'check')
    return merge ? done(`${checks} passed`) : current(run.pr ? 'In review' : `${checks} passed`)
  }
  if (outside) return phase('not seen', 'Not built with wl')
  const attempts = run.history.length || run.attempts
  if (merge) {
    const met = lastCheck?.criteria?.filter(({ status }) => status === 'passed').length
    return done(
      [
        amount(attempts, 'attempt'),
        ...(met ? [`${amount(met, 'criterion', 'criteria')} met`] : []),
      ].join(', '),
    )
  }
  if (run.phase === 'in review')
    return run.policyMerge?.commit
      ? done('Merged by the policy, and no person read it')
      : current('In review')
  if (run.phase === 'committed') return current('Committed')
  if (run.phase === 'blocked')
    return phase('stopped', `Stopped after ${amount(attempts, 'attempt')}`)
  if (run.phase === 'building' || run.buildStartedAt)
    return current(run.attempts ? `Attempt ${run.attempts} of ${run.limit ?? '?'}` : 'Building')
  return current('Ready to build')
}

function release({ run, runs }: PhaseInput): Phase {
  const out =
    run.kind === 'initiative'
      ? initiativeComplete(run, runs)
      : run.merge || (run.outside && !run.outside.branch)
  if (!out) return NOT_YET
  const rollout = rolloutLine(run)
  if (rollout) return run.rollout?.due === 'complete' ? done(rollout) : current(rollout)
  if (run.deploymentPending) return current('Waits for its deployment')
  if (run.merge) return done(`Merged on ${run.merge.at.slice(0, 10)}`)
  return done(run.outside?.since ? `Out since ${run.outside.since}` : 'Every slice is out')
}

function learn({ run, decisionDue, hasSuccess }: PhaseInput, released: boolean): Phase {
  if (run.learned)
    return done(`Decided to ${run.learned.decision}${run.learned.policy ? ', by the policy' : ''}`)
  if (run.partOf && !hasSuccess && !run.checkpoints)
    return phase('not needed', `Measured with ${run.partOf.slug}`)
  if (!released) return NOT_YET
  if (decisionDue) return current('Waits for your decision')
  const standing = checkpointStanding(run.checkpoints)
  if (standing) return current(standing)
  if (run.checkpoints?.history.length) return current('Measured, with no decision')
  return phase('not needed', 'Nothing to measure')
}

const ENDS = { dropped: 'Dropped here', closed: 'Closed without a merge' } as const

/** The five phases in their order, each with its state. At most one is where the work is now. */
export function phasesOf(input: PhaseInput): ViewPhase[] {
  const { run, group } = input
  const early = run.kind === 'question' || run.kind === 'problem'
  const first = [discover(input), define(input)]
  const rest = () => {
    // What it became has phases of its own.
    if (early) return first[1]?.state === 'done' || run.ended ? phase('not needed') : NOT_YET
    if (run.ended) return phase('not needed')
    return null
  }
  const defined = first.every(({ state }) => state !== 'current' && state !== 'not yet')
  const built = rest() ?? (defined ? build(input) : NOT_YET)
  const out = rest() ?? release(input)
  // A change that is on its way out is being released, even when nothing of it is current.
  const learned = rest() ?? learn(input, out.state === 'done')
  const all = [...first, built, out, learned]
  const at = all.findIndex(({ state }) => ['current', 'stopped', 'not yet'].includes(state))
  const end = ENDS[run.phase as keyof typeof ENDS]
  return PHASES.map((name, index) => {
    const own = all[index] ?? NOT_YET
    if (at < 0 || index < at) return { name, ...own }
    if (end) return { name, ...(index === at ? phase('stopped', end) : phase('not needed')) }
    if (index > at) return { name, ...own }
    if (group === 'stopped') return { name, ...own, state: 'stopped' }
    return { name, ...own }
  })
}
