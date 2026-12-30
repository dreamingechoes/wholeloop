// What a turn has in front of it: the files that it reads, the problems that it corrects and whether the
// policy decides its result. It is read once, before the client starts.

import { lstatSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { workingTree } from '../build/tree.js'
import { ATTEMPT_FILE } from '../goal/brief.js'
import { GUIDE_FILE, handGuide } from '../guides/give.js'
import { proposedText, standingOf } from '../plan/standing.js'
import { angleReview } from '../policy/angle-review.js'
import { approvalRestriction, ask } from '../policy/policy.js'
import { proposalNow } from '../policy/proposal.js'
import { feedbackBrief } from '../pr/status.js'
import { summaryPath } from '../pr/summary.js'
import { heldGate } from '../review/held.js'
import { standingNow } from '../review/round.js'
import type { Io } from '../shared/io.js'
import { pendingGate } from '../state/areas/rounds.js'
import { checkedTree } from '../state/run-state.js'
import { readRun, readRunFile } from '../state/store.js'
import { TEMPLATE_FILE } from '../templates/sections.js'
import { linkedSpec, specPath } from '../workspace/paths.js'
import { EARLIER_BUILD } from './earlier-build.js'
import { replanBrief, replanning } from './replan.js'
import { openFollowUp, reviewBrief, roundBrief } from './review.js'
import { specBrief } from './spec-review.js'
import type { TurnRequest } from './turn-request.js'

export type TurnBrief = ReturnType<typeof turnBrief>

/**
 * Prepare the files of a turn and read what is recorded before it. The result is compared with this
 * later, to know what the turn did.
 */
export function turnBrief(
  { step, policy, context, review, earlier, guide, reply }: TurnRequest,
  alone: boolean,
  io: Io,
) {
  const { root, work, store, run } = context
  // Before the turn begins, or what wl hands over would count as something that its model recorded.
  if (guide) handGuide({ root, store }, run, guide)
  const before = readRun(store, run.id)
  const origin = before[0]
  const spec = work === root ? specPath(root, run.slug) : linkedSpec(work, run.slug)
  const tracker = run.tracker ? join(dirname(spec), 'issue.md') : undefined
  const template =
    step === 'plan' && !review && readRunFile(store, run.id, TEMPLATE_FILE) !== null
      ? join(dirname(spec), TEMPLATE_FILE)
      : undefined
  const aim =
    step === 'plan' && !review && run.goalOf && readRunFile(store, run.id, ATTEMPT_FILE) !== null
      ? join(dirname(spec), ATTEMPT_FILE)
      : undefined
  const findings = review ? undefined : openFollowUp(run)
  const gate = step === 'build' && !review ? heldGate(run) && pendingGate(run) : undefined
  const last = gate?.reviews.at(-1)
  const tree = gate && run.lastCheck?.passed ? workingTree(work) : undefined
  const held =
    tree && run.lastCheck && checkedTree(run.lastCheck, tree) ? standingNow(root, run, tree) : null
  // Its findings stay with the build until another round, also when a correction broke a check.
  const correcting = Boolean(gate?.used && held !== 'passed' && !last?.passed)
  const specGate = step === 'plan' && !review ? run.planReviews : undefined
  const standing = specGate?.gate ? standingOf(context) : null
  const lastSpec = specGate?.used ? specGate.reviews.at(-1) : undefined
  const again = step === 'plan' && !review && !reply ? replanning(run) : undefined
  const specFindings =
    step === 'plan' || review
      ? lastSpec && standing !== 'passed' && !reply
        ? specBrief(lastSpec, before)
        : undefined
      : correcting && last
        ? roundBrief(last, before)
        : run.hostFeedback
          ? feedbackBrief(run.hostFeedback)
          : findings && reviewBrief(findings, before)
  const sentBack = again && standing !== 'passed' ? replanBrief(again) : undefined
  const brief = sentBack ? [sentBack, specFindings ?? ''].join('\n') : specFindings
  const feedback = brief === undefined ? undefined : join(dirname(spec), 'feedback.md')
  if (feedback && brief !== undefined) {
    const path = join(dirname(specPath(root, run.slug)), 'feedback.md')
    try {
      if (!lstatSync(path).isFile())
        return ask('The recorded feedback work file must be a regular file.')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    writeFileSync(path, brief)
  }
  const summary = summaryPath(root, work, run.slug)
  const handover = earlier === undefined ? undefined : join(dirname(spec), EARLIER_BUILD)
  const covered =
    run.approvals === 'spec-and-result' &&
    policy.points.includes('result') &&
    !approvalRestriction(root, io.env, 'result') &&
    !approvalRestriction(work, io.env, 'result')
  const resultByPolicy =
    covered &&
    (run.review
      ? !run.review.findings.length
      : held === 'passed' && tree && 'evidence' in angleReview(context, policy, tree, io.env))
  const written = step === 'plan' && !review ? proposedText(context) : null
  const proposed = run.criteria
    ? written
      ? proposalNow(context, policy, written, io.env)
      : { problem: 'Nothing is proposed yet.' }
    : null
  const guideFile = guide && join(dirname(spec), GUIDE_FILE)
  return {
    ...{ alone, before, origin, spec, tracker, template, aim, findings, gate, held, correcting },
    ...{ specGate, standing, specFindings, sentBack, feedback, summary, handover, covered },
    ...{ resultByPolicy, proposed, guideFile },
  }
}
