// What the commands that tell where the work is print, and the ones that end it.
import { decisionOption, opposingCase } from '../against.js'
import { recordedBoard } from '../board.js'
import { checkpoints, flagRemoval, impactRow, nextTaskRecord } from '../checkpoints.js'
import { personCheck } from '../confirm.js'
import { cardMove, escalation, factoryService, factoryState } from '../factory.js'
import { goalRun, goalSummary, goalUnmeasured } from '../goal.js'
import { headlessState, headlessStop } from '../headless.js'
import { maintenanceRun, maintenanceSummary } from '../maintenance.js'
import { metricReport, toolMetricReport } from '../metrics.js'
import { outside } from '../outcome.js'
import {
  agreedCriteria,
  laterRecord,
  policyMerge,
  policyRecord,
  policySummary,
  reviewEvidence,
  trackerItem,
} from '../policy.js'
import { knownError, repairOrigin } from '../product-errors.js'
import { proofReport } from '../proof.js'
import { proofCheckReport } from '../proof-check.js'
import { publication } from '../publication.js'
import {
  briefCheck,
  briefCount,
  checkCost,
  doneWithout,
  researchAngle,
  researchPlace,
  reservedCost,
} from '../research.js'
import {
  gateState,
  hostComment,
  hostFeedback,
  modelReview,
  planReviews,
  prObservation,
  replanned,
} from '../review.js'
import { releaseLaunch, rollout } from '../rollout.js'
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
} from '../schema.js'
import { actionSeenRecord } from '../seen.js'
import {
  adoptedLesson,
  afterRun,
  baseline,
  buildSettingsDecision,
  changeFlow,
  clientSession,
  frameDecision,
  rehearsalGap,
  reservedStanding,
  reservedWritten,
  runLink,
  scope,
  slice,
  strings,
  taskDifficulty,
  workType,
} from '../shared.js'
import { signalRun, signalsSummary, unreproduced } from '../signals.js'
import { viewReport } from '../view.js'
import { invalidEvent, lastCheck, leftoverWorktree, run } from './common.js'

const nextAction = object({
  skill: optional(string),
  args: optional(string),
  slug: nullable(string),
  command: string,
})

export const statusOutputs = {
  'wholeloop/done@1': object({ ...run, result: string, note: optional(string), next: string }),
  'wholeloop/drop@1': object({
    host: optional(oneOf('github', 'gitlab')),
    ...run,
    reason: string,
    /** The slices that were not started, when a scope was dropped. */
    leftOut: optional(strings),
    /** The scopes dropped with their initiative. */
    scopes: optional(strings),
    cleanup: object({
      deleteRemoteBranch: optional(string),
      closeDraft: optional(string),
      clean: optional(string),
      deleteLocalBranch: optional(string),
      switchBranch: optional(string),
      removeWorktree: optional(string),
      uncommitted: strings,
    }),
  }),
  'wholeloop/next@1': object({
    elsewhere: optional(array(nextAction)),
    also: optional(array(nextAction)),
    more: number,
    followNow: boolean,
    kind: oneOf('build', 'slice', 'idea', 'frame', 'pr', 'discover', 'plan', 'release', 'learn'),
    slug: nullable(string),
    text: string,
    command: string,
    skill: optional(string),
    args: optional(string),
    otherSession: optional(literal(true)),
  }),
  'wholeloop/status@2': object({
    factory: optional(factoryState),
    factoryService: optional(factoryService),
    parked: optional(array(escalation)),
    policy: optional(policySummary),
    maintenance: optional(maintenanceSummary),
    signals: optional(signalsSummary),
    /** Results that take several changes, apart from the changes themselves (#604). */
    goals: optional(array(goalSummary)),
    leftoverWorktrees: optional(array(leftoverWorktree)),
    scope: oneOf('all', 'repository'),
    runs: array(
      object({
        slug: string,
        branch: nullable(string),
        base: nullable(string),
        worktree: nullable(string),
        limit: nullable(number),
        repo: string,
        approvals: nullable(string),
        verify: nullable(string),
        baseline: nullable(baseline),
        launch: optional(releaseLaunch),
        impact: optional(array(impactRow)),
        confirmations: optional(array(personCheck)),
        checkpoints: optional(checkpoints),
        flagRemoval: optional(flagRemoval),
        board: optional(recordedBoard),
        knownErrors: optional(array(knownError)),
        repairs: optional(repairOrigin),
        rollout: optional(rollout),
        deploymentPending: optional(literal(true)),
        learned: nullable(
          object({
            decision: string,
            note: nullable(string),
            against: optional(decisionOption),
            policy: optional(string),
          }),
        ),
        nextTask: optional(nextTaskRecord),
        cases: optional(array(opposingCase)),
        tracker: optional(trackerItem),
        /** What was different in the task before the work was published (#665). */
        taskNote: optional(string),
        /** The changes of the task that the person goes on with. */
        tasksAccepted: optional(array(string)),
        chosen: optional(string),
        criteria: optional(agreedCriteria),
        requeuedFrom: optional(runLink),
        sliceSlug: optional(string),
        policyDecisions: optional(array(policyRecord)),
        laterDecisions: optional(array(laterRecord)),
        policyMerge: optional(policyMerge),
        review: optional(reviewEvidence),
        prObservation: optional(prObservation),
        hostFeedback: optional(hostFeedback),
        followUps: optional(number),
        waitingComments: optional(array(hostComment)),
        toldComments: optional(array(string)),
        modelReviews: optional(array(modelReview)),
        planReviews: optional(planReviews),
        gate: optional(gateState),
        replanned: optional(replanned),
        integrated: optional(object({ branch: string, commit: string })),
        ready: optional(literal(true)),
        decisionState: optional(
          object({
            rollout: optional(string),
            checkpoint: optional(string),
            learn: optional(string),
          }),
        ),
        metrics: optional(array(metricReport)),
        toolMetrics: optional(array(toolMetricReport)),
        commit: nullable(string),
        after: nullable(afterRun),
        attempts: number,
        lastCheck: nullable(lastCheck),
        reserved: optional(reservedStanding),
        reservedWritten: optional(reservedWritten),
        reserveCosts: optional(array(reservedCost)),
        from: optional(runLink),
        goalOf: optional(goalRun),
        unmeasured: optional(goalUnmeasured),
        goalAllowed: optional(strings),
        kind: oneOf('initiative', 'problem', 'change', 'question'),
        issue: nullable(number),
        lesson: nullable(adoptedLesson),
        slices: nullable(array(slice)),
        difficulty: optional(taskDifficulty),
        publication: optional(publication),
        scopes: optional(array(scope)),
        scopeOf: optional(runLink),
        workType: workType,
        flow: optional(changeFlow),
        partOf: nullable(runLink),
        why: nullable(string),
        specHash: nullable(string),
        id: string,
        research: optional(
          object({
            question: string,
            budget: number,
            spent: nullable(number),
            sources: optional(array(researchPlace)),
            check: optional(briefCheck),
            checkCosts: optional(array(checkCost)),
            angles: optional(array(researchAngle)),
            without: optional(array(doneWithout)),
            found: optional(briefCount),
          }),
        ),
        planBudget: optional(
          object({
            budget: number,
            spent: nullable(number),
            explored: optional(nullable(number)),
            writing: optional(nullable(number)),
          }),
        ),
        frame: optional(
          object({ decision: frameDecision, note: string, against: optional(decisionOption) }),
        ),
        unheard: optional(literal(true)),
        preparing: optional(
          object({
            branch: string,
            worktree: string,
            base: string,
            pid: optional(number),
          }),
        ),
        setupCommits: strings,
        startChecks: optional(array(object({ name: string, command: string }))),
        settingsDecision: optional(buildSettingsDecision),
        history: array(
          object({
            attempt: number,
            passed: boolean,
            failing: strings,
            followUp: number,
            failedEvidence: optional(strings),
            reserved: optional(strings),
          }),
        ),
        followUp: number,
        updates: number,
        merging: nullable(object({ base: string, conflicts: strings })),
        notes: strings,
        notesRetired: optional(string),
        buildCommits: strings,
        committedTree: nullable(string),
        pr: nullable(object({ url: string, number: number, head: optional(string) })),
        merge: nullable(
          object({
            commit: string,
            at: string,
            confirmed: optional(strings),
            head: optional(string),
          }),
        ),
        unrehearsed: optional(rehearsalGap),
        dropReason: optional(string),
        buildStartedAt: nullable(string),
        lastSession: nullable(clientSession),
        headless: optional(headlessState),
        factoryStop: optional(headlessStop),
        /** The guides that its steps read, in order (#583). */
        guides: optional(array(object({ at: string, step: string, name: string }))),
        planningWorktree: optional(string),
        integrationBase: optional(string),
        maintenance: optional(maintenanceRun),
        signal: optional(signalRun),
        unreproduced: optional(unreproduced),
        /** A change that wl did not build, so nothing about its build is known. */
        outside: optional(outside),
        /** The person ended it with its decision or its spec, for others to go on. */
        ended: optional(object({ at: string, note: optional(string) })),
        unable: optional(array(object({ name: string, reason: string }))),
        /** What changed in both rounds of the last check (#703). */
        unsettled: optional(strings),
        /** The files that passed in an earlier version, which have to be checked once more. */
        again: optional(string),
        trackerComment: optional(oneOf('attempted', 'sent', 'unconfirmed')),
        card: optional(cardMove),
        seen: optional(array(actionSeenRecord)),
        updatedAt: string,
        /** The lines of its record that cannot be read. */
        damaged: optional(array(number)),
        phase: oneOf(
          'go',
          'researching',
          'briefed',
          'framing',
          'on hold',
          'planning',
          'approved',
          'building',
          'blocked',
          'committed',
          'in review',
          'released',
          'learned',
          'closed',
          'dropped',
          'missing',
          'done',
        ),
        replaced: optional(literal(true)),
        /** An initiative that waits only for the person's decision on its outcome. */
        decisionDue: optional(literal(true)),
        /** No longer set, because wl status asks nothing of the code host. wl next names a conflict. */
        conflicting: optional(literal(true)),
        /** What the run needs from the person, and since when. */
        group: optional(oneOf('waiting', 'stopped', 'working', 'review', 'other')),
        since: optional(string),
        /** What its headless turns took. Tokens are null when no client recorded them. */
        spent: optional(object({ turns: number, seconds: number, tokens: nullable(number) })),
        sessionReason: optional(string),
      }),
    ),
    invalidEvents: optional(array(invalidEvent)),
  }),
  'wholeloop/log@1': object({
    /** One run when a slug was named, otherwise every run of the repository. */
    scope: oneOf('run', 'repository'),
    run: optional(string),
    slug: optional(string),
    /** Where the entries start. Null for the whole story of a run. */
    since: nullable(string),
    /** When the person last saw the log of the repository in their own terminal. */
    lastLook: nullable(string),
    entries: array(
      object({
        at: string,
        run: string,
        slug: string,
        /** The type of the recorded event. */
        type: string,
        text: string,
        /** The question itself, when the message around it is long. */
        short: optional(string),
        /** The rest of what was recorded, such as each finding of a review. */
        details: optional(strings),
        /** What was seen after an action that others see. */
        seen: optional(string),
        /** What the turn took, for an entry that is a turn. */
        seconds: optional(number),
        tokens: optional(nullable(number)),
        /** The version of wl that started the turn, or null when its record does not say it. */
        wl: optional(nullable(string)),
      }),
    ),
    invalidEvents: optional(array(invalidEvent)),
  }),
  'wholeloop/open@1': object({
    ...run,
    folder: nullable(string),
    checkout: nullable(string),
    /** The new file of the repository that holds the document. */
    written: optional(string),
  }),
  'wholeloop/view@1': viewReport,
  'wholeloop/proof@1': proofReport,
  'wholeloop/proof-check@1': proofCheckReport,
}
