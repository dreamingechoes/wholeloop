// Recorded events are the source of truth for projection. Optional fields keep older logs readable.

import { caseEnded, casePoint, caseSettles, caseStarted, decisionOption } from './against.js'
import { boardContent } from './board.js'
import { checkpoint, flagRemoval, impactRow, nextTask } from './checkpoints.js'
import { personCheck } from './confirm.js'
import { cardMove, escalationKind, intakePause, leftItem, notificationState } from './factory.js'
import { keptForecast, stepCost } from './forecast.js'
import {
  goalAmount,
  goalEnd,
  goalMeasured,
  goalOrigin,
  goalReading,
  goalTerms,
  goalUnmeasured,
} from './goal.js'
import { givenGuide } from './guides.js'
import {
  headlessInterruption,
  headlessMove,
  headlessStep,
  headlessStop,
  headlessTurn,
  reservesTurn,
  stepChoice,
  stepChoices,
} from './headless.js'
import { maintenanceOrigin } from './maintenance.js'
import {
  metricDefinition,
  metricReport,
  toolMetricDefinition,
  toolMetricReport,
} from './metrics.js'
import { branchCheck, outsideChange } from './outcome.js'
import {
  agreedCriteria,
  laterDecision,
  mergeMethod,
  pipelineState,
  policyDecision,
  policyPoint,
  reviewEvidence,
  trackerItem,
} from './policy.js'
import { errorReading, knownError, repairOrigin } from './product-errors.js'
import { publishedItem } from './publication.js'
import {
  angleFound,
  angleLooked,
  angleProposed,
  angleRead,
  angleReading,
  angleTurnEnded,
  briefCount,
  briefResults,
  checkCost,
  checkEnded,
  checkResultFields,
  checkStarted,
  doneWithout,
  researchPlace,
  researchSources,
} from './research.js'
import {
  acceptedReview,
  angleScore,
  gateRound,
  hostFeedback,
  planAccepted,
  planRound,
  prObservation,
  replanned,
  reviewFinding,
  reviewGate,
} from './review.js'
import { releaseLaunch, rollout } from './rollout.js'
import { preparation } from './rules.js'
import type { Shape } from './schema.js'
import {
  array,
  boolean,
  literal,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  union,
} from './schema.js'
import { actionSeen } from './seen.js'
import {
  adoptedLesson,
  afterRun,
  alteredCheck,
  baselineCheck,
  buildSettingsDecision,
  checkResult,
  clientSession,
  criterionResult,
  deployment,
  frameDecision,
  heard,
  ignoredFiles,
  learnDecision,
  rehearsalGap,
  rehearsalResult,
  reservedCheck,
  runLink,
  scope,
  slice,
  strings,
  taskDifficulty,
  workType,
  worktreeSetup,
} from './shared.js'
import { signalOrigin, unreproduced } from './signals.js'

export const eventSchemaName = 'wholeloop/event@3'

function event<const T extends string, const F extends Shape>(type: T, fields: F) {
  return object({
    schema: literal(eventSchemaName),
    at: string,
    run: string,
    repo: string,
    session: optional(clientSession),
    type: literal(type),
    ...fields,
  })
}

export const eventSchema = union(
  event('discover.started', {
    slug: string,
    question: string,
    budget: number,
    sources: optional(array(researchPlace)),
  }),
  event('discover.asked', { source: string, answered: boolean }),
  event('discover.checked', { spent: nullable(number), budget: number }),
  event('discover.finished', {
    spent: nullable(number),
    budget: number,
    // The words that a later check judges, so a result is dropped when they change (#456).
    answer: optional(string),
    findings: optional(strings),
    sources: optional(researchSources),
    cost: optional(stepCost),
    /** What the second look said about the findings, for a research from several angles (#526). */
    looked: optional(object({ by: string, results: briefResults })),
    without: optional(array(doneWithout)),
    /** How much it found and left open, for a list that shows no text of it. */
    found: optional(briefCount),
  }),
  event('discover.angle', angleProposed),
  event('discover.angle-reading', angleReading),
  // Apart from discover.asked, which says what the session itself asked.
  event('discover.angle-asked', { reader: string, source: string, answered: boolean }),
  event('discover.angle-found', angleFound),
  event('discover.angle-read', angleRead),
  event('discover.angle-looked', angleLooked),
  event('discover.angle-turn', angleTurnEnded),
  // Which guide a step read, and who read it (#583).
  event('guide.given', givenGuide),
  // What a step was expected to cost, kept so that nobody can judge it with a later one (#512).
  event('step.forecast', { forecast: keptForecast }),
  event('discover.verifying', checkStarted),
  event('discover.result', checkResultFields),
  event('discover.verified', checkEnded),
  // A frame may take its evidence from an earlier brief (#256).
  event('frame.started', { slug: string, problem: string, from: optional(runLink) }),
  event('frame.decided', {
    replyAt: optional(string),
    decision: frameDecision,
    note: string,
    heard: optional(heard),
    against: optional(decisionOption),
  }),
  // A result that takes several changes keeps a log of its own, which no change shares (#604).
  event('goal.started', { slug: string, goal: string }),
  // What the person is shown before they agree. The agreement takes these words and numbers.
  event('goal.checked', {
    hash: string,
    terms: goalTerms,
    reading: goalReading,
    /** Absent while something keeps it from being agreed. */
    ready: optional(literal(true)),
    replyAt: optional(string),
  }),
  event('goal.agreed', {
    hash: string,
    terms: goalTerms,
    reading: goalReading,
    /** The measure, its target and its guardrails are the ones agreed before, so its count goes on. */
    same: optional(literal(true)),
    heard,
    replyAt: optional(string),
  }),
  event('goal.read', {
    reading: goalReading,
    /** The attempt whose release gave the number, for a goal that is read after each one (#605). */
    attempt: optional(string),
  }),
  // Attempts without a gain ended it, or a later change took it back, and the person has an idea (#605).
  event('goal.continued', { idea: string, replyAt: optional(string) }),
  event('goal.ended', {
    reason: goalEnd,
    /** The last number that was read. */
    number: goalAmount,
    note: optional(string),
  }),
  // The best case against one option, written by another reader before the person decides (#528).
  event('decision.case-started', caseStarted),
  event('decision.case-point', casePoint),
  event('decision.case-settled', caseSettles),
  event('decision.case-ended', caseEnded),
  // Older plans recorded only the slug. Naming, links and budgets were added later.
  event('plan.started', {
    tracker: optional(trackerItem),
    requeuedFrom: optional(runLink),
    /** Why it went before the rest of the queue (#545). */
    chosen: optional(string),
    /** The task had no acceptance criteria, so its plan proposes them (#546). */
    criteria: optional(literal('proposed')),
    sliceSlug: optional(string),
    integrationBase: optional(string),
    maintenance: optional(maintenanceOrigin),
    signal: optional(signalOrigin),
    slug: string,
    idea: optional(string),
    workType: optional(workType),
    issue: optional(nullable(number)),
    after: optional(afterRun),
    repairs: optional(repairOrigin),
    lesson: optional(adoptedLesson),
    kind: optional(literal('initiative')),
    partOf: optional(runLink),
    from: optional(runLink),
    /** The goal that it is an attempt of (#605). */
    goalOf: optional(goalOrigin),
    budget: optional(number),
    // What its review has to reach before the approval. Lowering a setting does not change it (#527).
    gate: optional(reviewGate),
  }),
  // The check before the spec exists separates exploring from writing (#283).
  event('plan.checked', {
    spent: nullable(number),
    budget: number,
    writeAt: optional(number),
    written: optional(boolean),
    approvalHash: optional(string),
    /** The reserved checks that were shown with it. */
    reserved: optional(string),
    /** What keeps the written text from being approved (#623). */
    problems: optional(array(string)),
    /** What the spec leaves to the person without the tracker item asking for it. */
    personChecks: optional(array(string)),
    /** The criteria that the spec proposes for a task without any. */
    proposed: optional(array(string)),
  }),
  // Reviews of the text before its approval, and more rounds from the person (#527).
  event('plan.reviewed', { result: planRound }),
  event('plan.review-extended', { rounds: number }),
  // A revision confined to Success preserves the in-review build and its proof (#235).
  event('plan.approved', {
    replyAt: optional(string),
    policy: optional(policyDecision),
    criteria: optional(agreedCriteria),
    hash: string,
    workType: optional(workType),
    issue: optional(nullable(number)),
    slices: optional(array(slice)),
    scopes: optional(array(scope)),
    difficulty: optional(taskDifficulty),
    successOnly: optional(literal(true)),
    by: optional(oneOf('person', 'agent')),
    heard: optional(heard),
    spent: optional(nullable(number)),
    budget: optional(number),
    exploring: optional(nullable(number)),
    writing: optional(nullable(number)),
    cost: optional(stepCost),
    accepted: optional(planAccepted),
    reserved: optional(
      object({
        hash: string,
        count: number,
        /** Rules that sent the change back and are not the same now, or not there. */
        corrected: optional(array(string)),
      }),
    ),
  }),
  // What the person was shown before publishing. The creation refuses anything else (#473).
  event('plan.publication-shown', { digest: string }),
  // One for each item, as soon as it exists, so an interrupted publication can go on.
  event('plan.published', {
    destination: string,
    item: publishedItem,
    heard: optional(heard),
    replyAt: optional(string),
  }),
  // A scope keeps a log of its own, as a change does, so its rollout, its readings and its decision
  // never mix with those of the others. Each approval of the initiative records it as it is now.
  event('scope.started', { slug: string, initiative: runLink }),
  event('scope.approved', { scope, slices: array(slice) }),
  // Write the preparation before Git creates either part of a first worktree (#215).
  event('build.settings-requested', { hash: string }),
  event('build.settings-decided', {
    settings: buildSettingsDecision,
    heard,
    replyAt: optional(string),
  }),
  event('build.preparing', {
    branch: string,
    worktree: string,
    base: string,
    pid: optional(number),
  }),
  event('build.preparation-cleared', {}),
  event('build.setup', {
    command: nullable(string),
    manifests: string,
    locks: string,
    bindingSource: optional(string),
  }),
  event('build.started', {
    branch: string,
    base: string,
    limit: number,
    setupCommit: optional(string),
    approvals: optional(string),
    verify: optional(string),
    worktree: optional(string),
    setup: optional(worktreeSetup),
    // What had to pass when the build began. The person's own settings leave no diff (#463).
    checks: optional(array(object({ name: string, command: string }))),
    // What its review has to reach before the commit. Lowering a setting does not change it (#523).
    gate: optional(reviewGate),
  }),
  // A check can leave a different tree, for example when it rewrites tracked output (#284).
  event('check.recorded', {
    attempt: number,
    passed: boolean,
    tree: string,
    /** The files as the checks left them. Before `rewrites`, nothing had run on them again. */
    after: optional(string),
    /** What `rewritten-files` names, the only files that can differ between `tree` and `after`. */
    rewrites: optional(array(string)),
    ignored: optional(ignoredFiles),
    checks: array(checkResult),
    criteria: optional(array(criterionResult)),
    sensitivityProblem: optional(string),
    checksChanged: optional(array(string)),
    altered: optional(array(alteredCheck)),
    /** What the change moved, when it is an attempt of a goal (#605). */
    goal: optional(goalMeasured),
    reserved: optional(reservedCheck),
  }),
  event('goal.unmeasured', { unmeasured: goalUnmeasured }),
  // The person lets an attempt change what the measure is made of, up to these versions (#605).
  event('goal.allowed', { ids: array(string), replyAt: optional(string) }),
  // A tool was missing, so nothing was learnt about the change and no attempt counts (#593).
  event('reserved.extended', {}),
  // What a model wrote, without a word of it: the turn that builds can read the record.
  event('reserved.written', {
    count: number,
    left: number,
    hash: optional(string),
    writer: stepChoice,
    reader: stepChoice,
    /** The model that wrote them is the one that builds. */
    sameModel: optional(literal(true)),
    /** The policy that takes them. Without it, they wait for the approval of the person. */
    grant: optional(string),
    /** Why there are none, when its turns could not end. Nothing was decided about the task then. */
    problem: optional(string),
    /** Its turns, when no headless run has them. */
    turns: optional(array(checkCost)),
  }),
  event('reserved.accepted', { tree: string, note: string }),
  // Files changed in both rounds of an attempt, so its result was about none of them (#703).
  event('check.unsettled', { files: array(string) }),
  event('check.unable', { checks: array(object({ name: string, reason: string })) }),
  // The original timestamp survives when a check for the same tree is reused.
  event('check.baseline', {
    checkedAt: optional(string),
    commit: string,
    tree: string,
    passed: boolean,
    checks: array(baselineCheck),
    variables: optional(array(string)),
  }),
  // A reworded commit keeps its tree, which is what identifies the checked build (#31).
  event('build.committed', {
    policy: optional(policyDecision),
    heard: optional(literal('yes')),
    commit: string,
    tree: optional(string),
    reworded: optional(boolean),
    why: optional(string),
    hooks: optional(strings),
    /** The commit was made for a turn of this environment, so no hook of the repository ran (#609). */
    environment: optional(string),
    feedback: optional(strings),
    cost: optional(stepCost),
  }),
  event('build.noted', { note: string }),
  // The failure of a signal could not be made to happen, so there is nothing to correct (#552).
  event('build.unreproduced', { found: unreproduced }),
  // The build's reason for leaving the code as it is for a finding of the model's review, counted
  // from 1. When every finding has one and nothing changed, the same commit stands.
  // With `spec`, no code is right until the spec decides something else (#569).
  event('build.answered', { finding: number, reason: string, spec: optional(literal(true)) }),
  // The policy lets the model settle questions, so the plan is open again for what the review found.
  event('build.replanned', { replanned: replanned }),
  event('build.kept', { commit: string }),
  // A complete review of a build with a minimum. The commit reads what it says from here (#523).
  event('build.reviewed', { result: gateRound }),
  event('review.extended', { rounds: number }),
  event('review.accepted', { accepted: acceptedReview, heard: heard, replyAt: optional(string) }),
  event('notes.retired', { reason: string }),
  event('pr.observed', { observation: prObservation }),
  event('pr.followUp', { feedback: hostFeedback }),
  event('pr.opened', { url: string, number: number, policy: optional(policyDecision) }),
  event('pr.ready', { url: string, number: number, policy: optional(policyDecision) }),
  event('factory.worktree', { path: string }),
  event('factory.stopped', { stop: headlessStop }),
  event('factory.commented', { state: oneOf('attempted', 'sent', 'unconfirmed') }),
  event('factory.moved', { card: cardMove }),
  event('factory.seen', { seen: actionSeen }),
  // A watch keeps its own log. These have no run: `run` carries the watch's id.
  event('factory.watch-started', { interval: number, parallel: number, pid: number }),
  event('factory.passed', {
    pass: number,
    queued: number,
    answered: number,
    waiting: optional(string),
    notes: optional(strings),
    /** What stays in the queue for a reason that no earlier pass told. */
    left: optional(array(leftItem)),
  }),
  // The intake stopped for a problem of the project, and went on once it was solved (#549).
  event('factory.paused', { pause: intakePause }),
  event('factory.unpaused', { since: string }),
  event('factory.watch-ended', { reason: string, message: string }),
  event('factory.escalated', {
    kind: escalationKind,
    message: string,
    next: string,
    url: optional(string),
  }),
  event('factory.notified', { state: notificationState }),
  event('factory.answered', { id: string, text: string }),
  event('factory.resumed', { answer: string }),
  event('factory.answer-refused', { answer: string, message: string }),
  event('headless.started', {
    client: string,
    model: nullable(string),
    steps: optional(stepChoices),
  }),
  // Written before and during a turn, so another controller can finish what a dead one left.
  event('headless.turn-started', {
    step: headlessStep,
    review: optional(string),
    /** How many questions the review still asks. Their turns end one by one after this. */
    angles: optional(number),
    /** It works for the checks that the builder does not see, with a choice of its own. */
    reserves: optional(reservesTurn),
    using: optional(stepChoice),
    reserved: object({ tokens: number, seconds: number }),
  }),
  event('headless.client', { pid: number, process: optional(string) }),
  event('headless.conversation', { conversation: clientSession }),
  event('headless.interrupted', {
    interruption: headlessInterruption,
    found: strings,
    done: strings,
  }),
  event('headless.turn', { turn: headlessTurn }),
  event('headless.moved-up', headlessMove.properties),
  // Another model read the commit. It never counts as the person's review, policy.reviewed.
  event('headless.reviewed', {
    review: string,
    commit: string,
    tree: string,
    findings: array(reviewFinding),
    scores: optional(array(angleScore)),
  }),
  event('headless.stopped', { stop: headlessStop }),
  event('headless.refused', { step: headlessStep, message: string, next: string }),
  event('headless.replied', {
    id: string,
    text: optional(string),
    fingerprint: optional(string),
    conversation: clientSession,
  }),
  // What was different in the task before the work was published (#665). Without a note, it is as it was.
  event('task.noted', { note: optional(string) }),
  // The person read that the task changed, and goes on with the work as it is.
  event('task.accepted', { task: string }),
  event('policy.reviewed', { review: reviewEvidence }),
  event('policy.overridden', { point: policyPoint, note: string }),
  event('policy.integrated', { branch: string, commit: string, policy: policyDecision }),
  // Written before the host is asked, so an interruption after the merge is not merged twice (#646).
  event('policy.merging', {
    ...{ url: string, number: number, branch: string, head: string, base: string },
    method: mergeMethod,
    queued: optional(literal(true)),
    policy: laterDecision,
  }),
  event('policy.not-merged', { head: string, reason: string }),
  event('policy.merged', { commit: string, base: string, mergedAt: string }),
  event('policy.merge-checked', {
    commit: string,
    pipeline: pipelineState,
    checks: strings,
    broke: optional(literal(true)),
  }),
  event('policy.reverting', { url: string, number: number, head: string }),
  event('policy.not-reverted', { reason: string }),
  // Written before the host is asked, so that whoever comes after an interruption looks first (#705).
  event('policy.revert-merging', { url: string, head: string }),
  event('policy.reverted', { commit: string }),
  event('policy.merge-over', { by: oneOf('pipeline', 'person') }),
  // The release that follows is recorded by pr.merged, which does not say who decided it (#647).
  event('policy.released', { policy: laterDecision }),
  // Follow-ups count their attempts afresh (#83).
  event('build.reopened', { limit: optional(number), update: optional(literal(true)) }),
  // The merge stays uncommitted until the build checks its result (#247).
  event('build.updating', { base: string, conflicts: strings }),
  event('pr.updated', { url: string, number: number, commit: string }),
  event('pr.body-updated', {
    url: string,
    number: number,
    section: optional(string),
    note: optional(string),
    heard: optional(heard),
    replyAt: optional(string),
  }),
  event('pr.closed', { url: string, number: number }),
  event('run.dropped', { reason: string }),
  // A change that wl did not build, followed from its merge or from a day that the person gave (#591).
  event('outcome.started', {
    slug: string,
    purpose: optional(string),
    change: optional(outsideChange),
    number: optional(number),
    since: optional(string),
    rollout: optional(literal(true)),
  }),
  // A branch that somebody wrote, whose commit passed the checks (#592).
  event('branch.started', {
    ...{ slug: string, branch: string, commit: string, base: string },
    checks: array(branchCheck),
    issue: optional(number),
  }),
  event('branch.checked', {
    ...{ commit: string, base: string, checks: array(branchCheck) },
    issue: optional(number),
  }),
  event('outcome.updated', { purpose: string, rollout: optional(literal(true)) }),
  event('outcome.written', { hash: string, heard, replyAt: optional(string) }),
  // The person ends the work with what it has, for others to go on (#590).
  event('run.done', { note: optional(string) }),
  // A squash merge may have a different commit from the head the reviewer saw (#207).
  event('pr.merged', {
    url: string,
    number: number,
    commit: string,
    mergedAt: string,
    head: optional(string),
    confirmed: optional(strings),
  }),
  // Success checks count in the learn step, even before a decision is given (#153).
  event('criterion.confirmed', { confirmation: personCheck, replyAt: optional(string) }),
  event('learn.checked', {
    observation: optional(array(object({ name: string, value: string }))),
    replyAt: optional(string),
    inputState: optional(string),
    inputChange: optional(string),
  }),
  event('learn.slice-completed', { initiative: string }),
  event('learn.checkpoint', {
    checkpoint,
    against: optional(decisionOption),
    decisionState: optional(string),
    replyAt: optional(string),
    inputState: optional(string),
    inputChange: optional(string),
  }),
  event('learn.flag-removal', { followUp: flagRemoval }),
  // Written before the task is made, with a mark that finds it when the answer is lost (#648).
  event('learn.next-task', { task: nextTask }),
  // What the person was shown before creating the board. The creation refuses anything else (#496).
  event('learn.board-shown', { digest: string }),
  event('learn.board', {
    destination: string,
    evidence: oneOf('observed', 'declared by the person', 'prepared'),
    url: optional(string),
    file: optional(string),
    content: boardContent,
    heard: optional(heard),
    replyAt: optional(string),
  }),
  // What an error tracker saw since the change reached people. It asks for an answer only when it has
  // an error that no earlier reading had (#503).
  event('errors.read', { reading: errorReading, period: optional(string) }),
  event('errors.known', {
    error: knownError,
    heard: optional(heard),
    replyAt: optional(string),
  }),
  event('release.launch', { launch: releaseLaunch }),
  event('release.deployment-pending', {}),
  event('release.deployment-settled', {}),
  event('rollout.updated', {
    rollout,
    policy: optional(laterDecision),
    heard: optional(heard),
    decisionState: optional(string),
    replyAt: optional(string),
    inputState: optional(string),
    inputChange: optional(string),
  }),
  event('metric.defined', { definition: metricDefinition, note: optional(string) }),
  event('metric.read', {
    report: metricReport,
    period: optional(string),
    replyAt: optional(string),
  }),
  event('metric.tool-defined', { definition: toolMetricDefinition, note: optional(string) }),
  event('metric.tool-read', { report: toolMetricReport, key: string, period: optional(string) }),
  event('integration.tool-requested', { point: string, key: string }),
  event('integration.prepared', { preparation }),
  // Keep the production observation keyed to the build and approved check so retries reuse it.
  event('success.before-change', {
    tree: string,
    specHash: string,
    site: string,
    success: array(rehearsalResult),
  }),
  event('success.rehearsed', {
    head: string,
    preview: string,
    success: array(rehearsalResult),
  }),
  // Keep the refusal visible independently of what the session reports (#257).
  event('rehearse.refused', {
    reason: rehearsalGap,
    head: optional(nullable(string)),
    commented: optional(boolean),
  }),
  event('learn.recorded', {
    replyAt: optional(string),
    decisionState: optional(string),
    decision: learnDecision,
    note: optional(string),
    success: array(criterionResult),
    deployment: optional(deployment),
    heard: optional(heard),
    against: optional(decisionOption),
    impact: optional(array(impactRow)),
    policy: optional(laterDecision),
  }),
)
