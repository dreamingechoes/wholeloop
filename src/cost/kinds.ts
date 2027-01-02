// Which step each recorded event belongs to. A new kind of event has to be given one here (#502).
import type { RunEvent } from '../state/events.js'

export type StepKind =
  | 'discover'
  | 'frame'
  | 'plan'
  | 'revision'
  | 'build'
  | 'follow-up'
  | 'release'
  | 'rollout'
  | 'learn'
  | 'drop'

type Type = RunEvent['type']
/**
 * Where each event belongs. `around` is the step it happens in: before the release that is a plan or
 * a build, and after it a rollout or a checkpoint. `reading` says it in its period.
 */
export const STEP: { [T in Type]: StepKind | 'around' | 'reading' | 'apart' } = {
  // Researching a question is a step of its own, before any frame or plan (#254).
  'discover.started': 'discover',
  'discover.asked': 'discover',
  'discover.checked': 'discover',
  'discover.finished': 'discover',
  // A check runs in a conversation of its own, and what it spent is reported apart (#456).
  'discover.verifying': 'apart',
  'discover.result': 'apart',
  'discover.verified': 'apart',
  // So do the readers of a research from several angles (#526). Proposing an angle is of the session.
  'discover.angle': 'discover',
  'discover.angle-reading': 'apart',
  'discover.angle-asked': 'apart',
  'discover.angle-found': 'apart',
  'discover.angle-read': 'apart',
  'discover.angle-looked': 'apart',
  'discover.angle-turn': 'apart',
  // A case against a decision is written in a conversation of its own (#528).
  'decision.case-started': 'apart',
  'decision.case-point': 'apart',
  'decision.case-settled': 'apart',
  'decision.case-ended': 'apart',
  // Framing a problem and deciding on it is a step of its own, before any plan (#242).
  'frame.started': 'frame',
  'frame.decided': 'frame',
  // A goal has a log of its own, with no step of a change in it (#604).
  'goal.started': 'apart',
  'goal.checked': 'apart',
  'goal.agreed': 'apart',
  'goal.read': 'apart',
  'goal.ended': 'apart',
  'goal.continued': 'apart',
  'goal.allowed': 'apart',
  'goal.unmeasured': 'around',
  'plan.started': 'plan',
  'plan.checked': 'plan',
  'plan.reviewed': 'plan',
  'plan.review-extended': 'plan',
  'plan.approved': 'plan',
  // Publishing belongs to the planning around it, which can be a revision.
  'plan.publication-shown': 'around',
  'plan.published': 'around',
  'scope.started': 'around',
  'scope.approved': 'around',
  'build.reopened': 'follow-up',
  'build.answered': 'around',
  'build.committed': 'around',
  'build.kept': 'around',
  'build.replanned': 'around',
  'build.noted': 'around',
  'build.unreproduced': 'around',
  'build.preparation-cleared': 'around',
  'build.preparing': 'around',
  'build.reviewed': 'around',
  'build.settings-decided': 'around',
  'build.settings-requested': 'around',
  'build.setup': 'around',
  'build.started': 'around',
  'build.updating': 'around',
  'check.baseline': 'around',
  'check.recorded': 'around',
  'check.unable': 'around',
  'check.unsettled': 'around',
  'reserved.written': 'around',
  'reserved.extended': 'around',
  'reserved.accepted': 'around',
  'criterion.confirmed': 'around',
  'review.accepted': 'around',
  'review.extended': 'around',
  'integration.prepared': 'around',
  'integration.tool-requested': 'around',
  'metric.defined': 'around',
  'metric.tool-defined': 'around',
  'errors.known': 'around',
  'errors.read': 'reading',
  'metric.read': 'reading',
  'metric.tool-read': 'reading',
  'notes.retired': 'around',
  'policy.overridden': 'around',
  'policy.reviewed': 'around',
  'task.accepted': 'around',
  'task.noted': 'around',
  'pr.body-updated': 'around',
  'pr.closed': 'around',
  'pr.followUp': 'around',
  'pr.observed': 'around',
  'pr.opened': 'around',
  'pr.ready': 'around',
  'pr.updated': 'around',
  'success.before-change': 'around',
  'success.rehearsed': 'around',
  'rehearse.refused': 'around',
  'pr.merged': 'release',
  'policy.integrated': 'release',
  'policy.merging': 'release',
  'policy.not-merged': 'release',
  'policy.merged': 'release',
  'policy.merge-checked': 'release',
  'policy.reverting': 'release',
  'policy.not-reverted': 'release',
  'policy.revert-merging': 'release',
  'policy.reverted': 'release',
  'policy.merge-over': 'release',
  'policy.released': 'release',
  'release.launch': 'release',
  'release.deployment-pending': 'release',
  'release.deployment-settled': 'release',
  // Exposure, its decisions and messages, and the board that people follow it on (#502).
  'rollout.updated': 'rollout',
  'learn.board-shown': 'rollout',
  'learn.board': 'rollout',
  'learn.checked': 'learn',
  'learn.checkpoint': 'learn',
  'learn.recorded': 'learn',
  'learn.next-task': 'learn',
  'learn.flag-removal': 'learn',
  'learn.slice-completed': 'learn',
  'run.dropped': 'drop',
  'run.done': 'drop',
  'outcome.started': 'learn',
  'branch.started': 'around',
  'branch.checked': 'around',
  'outcome.updated': 'learn',
  'outcome.written': 'learn',
  'headless.client': 'apart',
  'headless.conversation': 'apart',
  'headless.interrupted': 'apart',
  'headless.ended': 'apart',
  'headless.moved-up': 'apart',
  'headless.refused': 'apart',
  'headless.replied': 'apart',
  'headless.reviewed': 'apart',
  'headless.started': 'apart',
  'headless.stopped': 'apart',
  'headless.turn': 'apart',
  'headless.turn-started': 'apart',
  'factory.answer-refused': 'apart',
  'factory.answered': 'apart',
  'factory.commented': 'apart',
  'factory.moved': 'apart',
  'factory.seen': 'apart',
  'factory.escalated': 'apart',
  'factory.notified': 'apart',
  'factory.passed': 'apart',
  'factory.paused': 'apart',
  'factory.unpaused': 'apart',
  'factory.resumed': 'apart',
  'factory.stopped': 'apart',
  'factory.watch-ended': 'apart',
  'factory.watch-started': 'apart',
  'factory.worktree': 'apart',
  'step.forecast': 'apart',
  // It says what a step read, and wl cost shows it next to that step (#583).
  'guide.given': 'apart',
}

/** The step a reading was taken for, when its period or the release before it says so. */
function readingFor(event: RunEvent, released: boolean): StepKind | undefined {
  if (
    event.type !== 'metric.read' &&
    event.type !== 'metric.tool-read' &&
    event.type !== 'errors.read'
  )
    return undefined
  // The period of a reading by a person starts with rollout-person.
  if (/^rollout\b/.test(event.period ?? '')) return 'rollout'
  // A checkpoint names its day. A reading with no period after the release comes from wl learn.
  return /:D\+\d+$/.test(event.period ?? '') || (released && !event.period) ? 'learn' : undefined
}

/** The step of each event, or null for what is reported apart. */
export function kindsOf(events: readonly RunEvent[]): (StepKind | null)[] {
  let released = false
  let building: 'build' | 'follow-up' = 'build'
  let current: StepKind | undefined
  const kinds = events.map((event) => {
    const step = STEP[event.type]
    if (step === 'apart') return null
    // An initiative merges nothing itself, so its first exposure or checkpoint says the same.
    if (event.type === 'pr.merged' || event.type === 'rollout.updated' || step === 'learn')
      released = true
    if (event.type === 'build.reopened') {
      released = false
      building = 'follow-up'
    }
    if (step === 'plan') building = 'build'
    const planned = /^(?:plan|scope|metric)\./.test(event.type)
    const kind =
      step === 'reading' || step === 'around'
        ? (readingFor(event, released) ?? (released || planned ? (current ?? 'plan') : building))
        : step
    current = kind
    return kind
  })
  // What follows the merge with no step of its own opens the step that comes next.
  let next: StepKind | null = null
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const kind = kinds[index] ?? null
    if (kind && kind !== 'release') next = kind === 'rollout' || kind === 'learn' ? kind : null
    else if (next && STEP[events[index]?.type as Type] === 'around') kinds[index] = next
  }
  return kinds
}

/**
 * What a run spent is counted over these spans, for its total and for the allowance of a policy. They
 * are the steps as they were before a rollout had one, so no total changes with the names (#502).
 */
export function spanOf({ type }: RunEvent, current: StepKind | undefined): StepKind {
  if (type === 'plan.publication-shown' || type === 'plan.published') return current ?? 'plan'
  if (/^learn\.(?:checked|checkpoint|recorded)$/.test(type)) return 'learn'
  if (type === 'pr.merged') return 'release'
  const step = STEP[type]
  return step === 'discover' ||
    step === 'frame' ||
    step === 'plan' ||
    step === 'follow-up' ||
    step === 'drop'
    ? step
    : current === 'follow-up'
      ? 'follow-up'
      : 'build'
}
