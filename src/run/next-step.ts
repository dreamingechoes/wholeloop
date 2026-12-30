// Which step a run takes next, or why it stops. It only decides: what it needs to know comes as facts, so
// every case can be tried without a repository, a client or a file.
import { criteriaStop, type personCriteria } from '../confirm/standing.js'
import { unmeasuredText } from '../goal/lines.js'
import { proposalStop } from '../plan/proposal.js'
import { reservedMoved, reservedSpent, reservedStop } from '../plan/reserved.js'
import type { PlanStanding } from '../plan/review-gate.js'
import { ALTERED, type angleReview } from '../policy/angle-review.js'
import { askedFor } from '../policy/decision.js'
import type { Policy } from '../policy/policy.js'
import type { proposalNow } from '../policy/proposal.js'
import { feedbackFor, forCurrentHead } from '../pr/status.js'
import { acceptanceLines } from '../review/acceptance.js'
import { choicesFor as gateChoices, type Standing, stopText } from '../review/gate.js'
import { unreproducedText } from '../signals/proof.js'
import { pendingGate } from '../state/areas/rounds.js'
import type { RunEvent } from '../state/events.js'
import { checkedTree, isUncommittedBuild, type RunState } from '../state/run-state.js'
import type { HeadlessStep, RunStep } from './guard.js'
import { hostWait, pullRequestStop, waitingStop } from './pull-request.js'
import { specWanted, specWantedStop } from './replan.js'
import { RESULT_DECISION, readySinceReply, SPEC_DECISION, SPEC_READY } from './reply.js'
import { pendingReview } from './review.js'
import { specStop } from './spec-review.js'
import { building, endpoint, needsRework, reaches } from './stage.js'
import { needsPerson, type Stop, stop } from './stops.js'

/**
 * What the decision reads. Whoever gathers them can wait until each one is asked for, because some need
 * the files of the build and most steps never look at those.
 */
export interface Facts {
  run: RunState
  events: readonly RunEvent[]
  grant: Policy
  /** The words of the person are in use, so what they answered is not asked again. */
  reply: boolean
  /** Somebody is there, in their own terminal. */
  person: boolean
  /** Another model reads the build after its commit. */
  reviewing: boolean
  now: number
  /** Where the review of the plan is, for a plan that has one. */
  standing: PlanStanding | null
  /** The criteria that wl proposed for a task without them, once they are written. */
  proposed: ReturnType<typeof proposalNow> | null
  /** Whether the settings keep the spec or the result for the person, whatever the policy says. */
  withheld: { spec: boolean; result: boolean }
  /** Whether nobody has to answer what the plan or the build asks. */
  decidesAlone: boolean
  reservedStands: boolean
  reservedRounds: number
  /** Why the reserved checks do not prove the change yet. */
  unproved: string | null
  /** Whether the files of the build are the ones of its last check. */
  checked: boolean
  /** Where the review that holds the build is, once its checks passed. */
  held: Standing | null
  /** What the review from several angles says of the files, and of what is committed. */
  angles: ReturnType<typeof angleReview>
  committedAngles: ReturnType<typeof angleReview> | null
  /** The criteria that only a person can see. */
  criteria: ReturnType<typeof personCriteria>
}

/** The criteria of the checked files that the person has not said to be met. */
function criteriaLeft(facts: Facts, step: HeadlessStep): Stop | null {
  const { run } = facts
  if (!run.lastCheck?.passed || !facts.checked) return null
  const left = criteriaStop(run.slug, facts.criteria, step === 'pull request')
  return left ? { ...needsPerson(run.slug, step, left.message, left.next), ...left } : null
}

/** The person approves the result, and first reads that it alters how it is checked. */
const resultText = (review: ReturnType<typeof angleReview>) =>
  'problem' in review && review.problem.startsWith(ALTERED)
    ? `${RESULT_DECISION} ${review.problem}`
    : RESULT_DECISION

/**
 * The next step, or the stop with its reason. The order of the questions is part of the answer:
 * what needs the person comes before what costs a turn.
 */
export function nextStep(facts: Facts): RunStep | Stop {
  const { run, grant, reply, person } = facts
  if (run.phase === 'dropped' && run.goalOf)
    return stop(
      'limit',
      `${run.slug} ended: ${(run.dropReason ?? 'dropped').replace(/\.$/, '')}.`,
      `wl goal ${run.goalOf.slug} shows what is left.`,
    )
  if (run.unmeasured && !reply)
    return needsPerson(
      run.slug,
      'build',
      `${unmeasuredText(run.unmeasured)} No attempt was used.`,
      run.unmeasured.kind === 'measure changed'
        ? `Let it with wl goal ${run.unmeasured.goal.slug} --allow ${run.slug} and continue with wl run ${run.slug}. Or ask for another way with wl run ${run.slug} --reply "<answer>".`
        : `Correct what failed, then continue with wl run ${run.slug} --reply "<what you did>".`,
    )
  const asked = pullRequestStop(run, facts.events, grant, person)
  if (asked) return asked
  // A person who says more about the failure starts the build again with their words.
  if (run.unreproduced && !reply)
    return needsPerson(
      run.slug,
      'build',
      unreproducedText(run, run.unreproduced),
      `Answer with what is missing: wl run ${run.slug} --reply "<answer>". Or end it with wl drop ${run.slug} "<why>".`,
    )
  if (facts.reviewing && run.specHash && grant.until !== 'planned') {
    const pending = pendingReview(run, run.history.length < grant.attempts)
    if (pending) return pending === 'review' ? 'review' : 'build'
  }
  const rework = needsRework(run, person)
  if (!person && !rework && forCurrentHead(run)) {
    const waiting = waitingStop(run)
    if (waiting) return waiting
  }
  if (!rework && reaches(endpoint(run), grant.until))
    return stop('endpoint', `Reached ${grant.until}.`, 'Review the recorded work.')
  if (!run.specHash) return planStep(facts)
  return building(run, person) ? buildStep(facts, rework) : pullRequestStep(facts)
}

function planStep(facts: Facts): RunStep | Stop {
  const { run, grant, reply } = facts
  const standing = reply ? null : facts.standing
  if (standing === 'review') return 'review'
  if (standing === 'correct') return 'plan'
  const proposed = reply || !run.criteria || standing === 'stopped' ? null : facts.proposed
  // What the review asks is in the text by now, next to the criteria that it is about.
  if (
    proposed &&
    (proposed.problem ||
      standing === 'question' ||
      (proposed.questions.length && !facts.decidesAlone))
  ) {
    const { message, next, proposal } = proposalStop(run, proposed)
    return { ...needsPerson(run.slug, 'plan', message, next), proposal }
  }
  if (standing === 'question') {
    const { message } = specStop(run, standing)
    return needsPerson(run.slug, 'plan', message)
  }
  if (standing === 'stopped') {
    const { message, next } = specStop(run, standing)
    return { ...needsPerson(run.slug, 'plan', message, next), held: true }
  }
  const checked = facts.events
    .slice()
    .reverse()
    .find((event) => event.type === 'plan.checked')
  if (
    !reply &&
    checked?.type === 'plan.checked' &&
    checked.approvalHash &&
    (!askedFor(run, grant) || !grant.points.includes('spec') || facts.withheld.spec)
  )
    return needsPerson(run.slug, 'plan', readySinceReply(facts.events) ? SPEC_READY : SPEC_DECISION)
  return 'plan'
}

function buildStep(facts: Facts, rework: boolean): RunStep | Stop {
  const { run, grant, reply } = facts
  // A turn would only find out at its first check, and nobody but the person can approve them.
  if (!facts.reservedStands) {
    const { message, next } = reservedMoved(run.slug)
    return needsPerson(run.slug, 'build', message, next)
  }
  const { reservedRounds: rounds, held } = facts
  const spent = reservedSpent(run, rounds)
  if (spent.length) {
    const { message, next } = reservedStop(run.slug, spent, rounds)
    return { ...needsPerson(run.slug, 'build', message, next), held: true }
  }
  const wanted = reply ? null : specWanted(run)
  if (wanted) {
    // What a pull request already shows is changed by the person, and not by a plan behind it.
    const able = isUncommittedBuild(run) && run.phase !== 'blocked'
    const left = run.history.length < grant.attempts
    if (able && left && !run.replanned && facts.decidesAlone) return 'plan'
    const { message, next } = specWantedStop(run.slug, wanted, Boolean(run.replanned))
    return needsPerson(run.slug, 'build', message, next)
  }
  if (
    run.phase === 'blocked' ||
    (run.history.length >= grant.attempts && (rework || !run.lastCheck?.passed))
  )
    return stop(
      'limit',
      `The build reached its ${run.history.length >= grant.attempts ? grant.attempts : (run.limit ?? grant.attempts)} attempts.`,
      rework
        ? 'Review the remaining authorization with wl policy show.'
        : `Review the failed checks with wl build finish ${run.slug}.`,
    )
  const qa = run.gate?.qa
  if (
    held === 'review' &&
    qa &&
    qa.used >= qa.rounds &&
    (qa.accepted?.tree ?? qa.reviews.at(-1)?.tree) !== run.lastCheck?.tree
  )
    return {
      ...needsPerson(
        run.slug,
        'build',
        `QA used ${qa.used} rounds. Nothing was committed.`,
        `wl build start ${run.slug} --review-rounds ${qa.used + 1}`,
      ),
      held: true,
    }
  if (held === 'review') return 'review'
  const stoppedGate = pendingGate(run)
  if (held === 'stopped' && run.gate?.qa?.stopped) {
    const lines = acceptanceLines(run.slug, run.gate.qa)
    return {
      ...needsPerson(run.slug, 'build', lines.join('\n'), `wl build finish ${run.slug}`),
      held: true,
    }
  }
  if (held === 'stopped' && stoppedGate)
    return {
      ...needsPerson(
        run.slug,
        'build',
        `${stopText(stoppedGate)} Nothing was committed.`,
        `Look at it with wl review show ${run.slug}. Then choose one: ${gateChoices(run.slug, stoppedGate.rounds).join('; ')}.`,
      ),
      held: true,
    }
  if (held === 'correct' && run.history.length >= grant.attempts)
    return stop(
      'limit',
      `The build used its ${grant.attempts} attempts, and its review still has open findings. Nothing was committed.`,
      `See them with wl review show ${run.slug}.`,
    )
  if (held === 'correct') return 'build'
  const unproved = grant.points.includes('result') ? facts.unproved : null
  if (
    !reply &&
    !rework &&
    (run.approvals === 'spec-and-result' || facts.withheld.result) &&
    run.lastCheck?.passed &&
    facts.checked &&
    (!grant.points.includes('result') ||
      facts.withheld.result ||
      (run.review && checkedTree(run.lastCheck, run.review.tree)
        ? run.review.findings.length
        : held !== 'passed' || unproved || 'problem' in facts.angles))
  )
    return needsPerson(
      run.slug,
      'build',
      `${resultText(facts.angles)}${unproved ? ` ${unproved}` : ''}`,
      `Review with wl build finish ${run.slug}, then answer with wl run ${run.slug} --reply "<answer>".`,
    )
  // The policy takes the result, and some of its criteria can be only for the person to see.
  const decides = run.approvals === 'spec-and-result' && grant.points.includes('result')
  const left = !reply && !rework && decides ? criteriaLeft(facts, 'build') : null
  if (left) return left
  return 'build'
}

function pullRequestStep(facts: Facts): RunStep | Stop {
  const { run, grant, now } = facts
  if (!run.pr || (run.pr.head && run.pr.head !== run.commit)) return 'pull request'
  if (run.ready)
    return needsPerson(
      run.slug,
      'pull request',
      'The integration branch has not received the reviewed pull request.',
      'Run wl factory to integrate reviewed work under an integration policy.',
    )
  const read = run.review?.tree === run.committedTree
  const angles = read || !run.committedTree ? null : facts.committedAngles
  const unproved = facts.unproved
  if (
    !grant.points.includes('ready') ||
    (read ? run.review?.findings.length : !angles || 'problem' in angles || unproved)
  )
    return {
      ...needsPerson(
        run.slug,
        'pull request',
        `Review the committed tree ${run.committedTree}. Marking the pull request ready needs a clear review and authorization.${grant.review && angles && 'problem' in angles ? ` ${angles.problem}` : ''}${unproved && !read ? ` ${unproved}` : ''}`,
        `Review ${run.pr.url}, then run wl run ${run.slug} --reply "approve", or wl policy review ${run.slug} --finding "<finding>".`,
      ),
      ...(run.committedTree ? { fingerprint: run.committedTree } : {}),
    }
  const left = criteriaLeft(facts, 'pull request')
  if (left) return left
  const waits = read ? null : hostWait(run, facts.events, now)
  if (waits)
    return {
      ...stop(
        'endpoint',
        waits,
        `A factory watch marks it ready once they pass. wl run ${run.slug} waits for them too.`,
      ),
      waiting: true,
    }
  return 'pull request'
}

/**
 * What a published pull request asks of a policy, with nobody typing: a follow-up, the person, or
 * nothing (null).
 */
export function afterPublishing(facts: Facts): 'follow-up' | 'ready' | Stop | null {
  const { run, grant } = facts
  if (!reaches(grant.until, 'draft')) return null
  const asked =
    pullRequestStop(run, facts.events, grant, false) ??
    (feedbackFor(run, false) ? null : waitingStop(run))
  if (asked) return asked
  if (feedbackFor(run, false)) {
    const next = nextStep(facts)
    return typeof next === 'string' ? 'follow-up' : next
  }
  // Only a review by angles goes on by itself. A person who has to review was already told.
  if (!grant.review || run.ready || !reaches(grant.until, 'ready')) return null
  const next = nextStep(facts)
  if (next === 'pull request') return 'ready'
  return typeof next === 'string' || next.reason === 'endpoint' ? null : next
}
