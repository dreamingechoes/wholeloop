// Public CLI contracts describe the values at the wire boundary (#311). Command and projection
// types may evolve internally, but an existing schema keeps the meanings already published.

import { decisionOption, opposingCase } from './against.js'
import { approvePlan } from './approval.js'
import { board, boardDestination, boardStanding, recordedBoard } from './board.js'
import { checkpoints, flagRemoval, impactRow, nextTaskRecord } from './checkpoints.js'
import { personCheck } from './confirm.js'
import {
  answerReport,
  cardMove,
  escalation,
  factoryAccept,
  factoryNext,
  factoryReport,
  factoryService,
  factoryServiceCheck,
  factoryServiceReport,
  factoryState,
} from './factory.js'
import { forecastResult, keptForecast, policyEnough } from './forecast.js'
import {
  goalAmount,
  goalAttempt,
  goalCheck,
  goalMeasured,
  goalReport,
  goalRun,
  goalSummary,
  goalTerms,
  goalUnmeasured,
  goalUse,
} from './goal.js'
import { guideList, startGuide } from './guides.js'
import {
  angleSource,
  checkSource,
  difficultyRow,
  headlessReport,
  headlessState,
  headlessStop,
  modelCost,
  movedUp,
  reviewSource,
  stepChoice,
  stepSource,
} from './headless.js'
import { integrationBinding, recipeProposal, recipeSource } from './integrations.js'
import { isolationTrial } from './isolation.js'
import {
  maintenanceRun,
  maintenanceSummary,
  maintenanceUse,
  proposalFields,
  routineReport,
} from './maintenance.js'
import { metricBinding, metricReport, toolMetricReport } from './metrics.js'
import { outside, outsideChange } from './outcome.js'
import {
  agreedCriteria,
  laterRecord,
  laterRecordFields,
  policyDecision,
  policyMerge,
  policyRecord,
  policyRecordFields,
  policySummary,
  policySummaryFields,
  policyUsage,
  policyVariables,
  reviewEvidence,
  trackerItem,
} from './policy.js'
import { errorReport, knownError, productError, repairOrigin } from './product-errors.js'
import { proofReport } from './proof.js'
import { proofCheckReport } from './proof-check.js'
import { publication, publicationDestination } from './publication.js'
import { rehearsal, rehearsalStanding } from './rehearsal.js'
import {
  angleCost,
  angleFound,
  angleRead,
  briefCheck,
  briefCount,
  briefResults,
  checkCost,
  checkResultFields,
  doneWithout,
  placeFields,
  researchAngle,
  researchAngleFields,
  researchPlace,
  researchSources,
} from './research.js'
import {
  acceptedReview,
  angleEntry,
  angleRow,
  gateState,
  hostComment,
  hostFeedback,
  modelReview,
  planReviews,
  prObservation,
  replanned,
  reviewResult,
  reviewSession,
} from './review.js'
import { releaseLaunch, rollout } from './rollout.js'
import { preparation, repositoryRule, ruleConflict, skillHandoff, unreadRule } from './rules.js'
import {
  array,
  boolean,
  literal,
  nil,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  union,
  type Value,
} from './schema.js'
import { actionSeen, actionSeenRecord } from './seen.js'
import { setupReport, setupTrial } from './setup.js'
import {
  adoptedLesson,
  afterRun,
  alteredCheck,
  baseline,
  buildSettingsDecision,
  checkResult,
  clientSession,
  criterionResult,
  deployment,
  difficultyLevel,
  frameDecision,
  heard,
  ignoredFiles,
  learnDecision,
  rehearsalGap,
  rehearsalResult,
  reservedCheck,
  reservedOutput,
  reservedStanding,
  reservedWritten,
  runLink,
  scope,
  slice,
  strings,
  taskDifficulty,
  workType,
} from './shared.js'
import {
  signalExplained,
  signalItem,
  signalRun,
  signalsReport,
  signalsSummary,
  signalUse,
  unreproduced,
} from './signals.js'
import { tourReport } from './tour.js'
import { viewReport } from './view.js'

const run = runLink.properties
const check = object({ name: string, command: string })
const lastCheck = object({
  attempt: number,
  passed: boolean,
  tree: string,
  after: optional(string),
  rewrites: optional(strings),
  ignored: optional(ignoredFiles),
  checks: array(checkResult),
  criteria: nullable(array(criterionResult)),
  sensitivityProblem: optional(string),
  checksChanged: optional(strings),
  altered: optional(array(alteredCheck)),
  goal: optional(goalMeasured),
  reserved: optional(reservedCheck),
})
const finding = object({ name: string, ok: boolean, detail: string })
const leftoverWorktree = object({
  path: string,
  command: string,
  clean: optional(string),
  uncommitted: optional(strings),
})
const lesson = object({
  id: string,
  pattern: oneOf(
    'first-attempt',
    'first-attempt-criteria',
    'own-check',
    'unverified-tests',
    'out-of-attempts',
    'failing-base',
    'sent-back',
  ),
  finding: string,
  runs: strings,
  details: optional(strings),
  suggestion: string,
  file: optional(string),
})
const budgetStanding = oneOf('unknown', 'under', 'near', 'over')
const writingMedian = object({ median: number, plans: number })
const invalidEvent = object({ run: string, line: number })

const tokens = object({ output: number, input: number, cacheWrite: number, cacheRead: number })
const cost = {
  tokens: nullable(tokens),
  seconds: number,
  activeSeconds: nullable(number),
  messages: nullable(number),
  toolCalls: nullable(number),
  subagents: optional(object({ threads: number, tokens })),
}
const costTotal = object(cost)
const costReport = object({
  ...run,
  steps: array(
    object({
      ...cost,
      step: string,
      number: optional(number),
      from: string,
      to: string,
      source: oneOf('none', 'recorded', 'found'),
      sessions: array(clientSession),
      sharedTurn: optional(literal(true)),
      /** The models that answered, without those of subagents. */
      models: optional(strings),
      /** The guides that the step read (#583). */
      guides: optional(strings),
      reason: nullable(string),
    }),
  ),
  total: costTotal,
  /** What each step was expected to cost before it started, and what it cost. */
  forecasts: optional(array(forecastResult)),
  /** The build went on with the model of a more difficult level. */
  movedUp: optional(movedUp),
  /** What each client and model spent in the headless turns. */
  models: optional(array(modelCost)),
  /** What each source of a research cost, when each one had its own reader. */
  angles: optional(array(angleCost)),
  dropped: optional(object({ reason: string })),
  between: object({ turns: number, outputTokens: number }),
})
const briefOrigin = object({
  kind: literal('brief'),
  slug: string,
  question: string,
  answer: string,
  findings: strings,
  unknowns: string,
  results: optional(briefResults),
})
const frameOrigin = object({
  kind: literal('problem'),
  slug: string,
  note: string,
  problem: string,
  evidence: strings,
  unknowns: string,
  successMeasure: string,
})
const planStart = {
  ...run,
  rules: optional(array(repositoryRule)),
  handoffs: optional(array(skillHandoff)),
  template: optional(string),
  site: optional(string),
  app: optional(object({ start: string, ready: strings })),
  from: optional(union(frameOrigin, briefOrigin)),
  budget: number,
  writingMedian: nullable(writingMedian),
  issue: nullable(number),
  guidance: nullable(string),
  approvals: oneOf('spec-and-result', 'spec', 'none'),
}
const slicePrd = object({
  problem: string,
  goal: string,
  why: optional(string),
  leavesOut: optional(string),
  risk: optional(string),
  scope: optional(object({ slug: string, delivers: string })),
  acceptance: array(object({ number, text: string })),
  metrics: array(
    object({
      metric: string,
      kind: oneOf('adoption', 'guardrail'),
      baseline: string,
      target: string,
      source: string,
      window: string,
      closingRule: string,
    }),
  ),
  flag: optional(string),
})
const checkReport = {
  passed: boolean,
  durationMs: number,
  checks: array(
    object({
      name: string,
      command: string,
      exitCode: nullable(number),
      durationMs: number,
      timedOut: boolean,
      summary: strings,
      location: optional(string),
      couldNotRun: optional(string),
    }),
  ),
}
const success = array(rehearsalResult)
const nextAction = object({
  skill: optional(string),
  args: optional(string),
  slug: nullable(string),
  command: string,
})

export const outputSchemas = {
  'wholeloop/build-commit@1': object({
    ...run,
    policy: optional(policyDecision),
    rules: optional(array(repositoryRule)),
    commit: string,
    recovered: boolean,
    hooks: array(oneOf('pre-commit', 'commit-msg')),
    /** Lines of the reason that only attribute the work. */
    leftOut: optional(array(string)),
  }),
  'wholeloop/build-finish@2': object({
    ...run,
    skill: optional(string),
    args: optional(string),
    passed: boolean,
    next: nullable(string),
    /** What the review of the build says about these files, when it has a minimum. */
    review: optional(
      object({
        standing: oneOf('review', 'correct', 'stopped', 'passed'),
        minimum: number,
        round: number,
        rounds: number,
        next: strings,
      }),
    ),
    changedSinceCheck: boolean,
    addedSinceCheck: strings,
    attempts: number,
    limit: nullable(number),
    lastCheck: nullable(lastCheck),
    criteria: array(criterionResult),
    diffStat: string,
    changeFile: string,
    committed: nullable(string),
    files: array(
      object({
        path: string,
        status: string,
        insertions: nullable(number),
        deletions: nullable(number),
      }),
    ),
    attention: array(object({ path: string, reason: string })),
    otherCommits: array(object({ sha: string, subject: string })),
    launchFile: optional(string),
  }),
  'wholeloop/build-answer@1': object({
    ...run,
    finding: number,
    reason: string,
    /** The finding needs another spec, and what to do about it. */
    spec: optional(literal(true)),
    next: optional(string),
  }),
  'wholeloop/build-note@1': object({ ...run, note: string }),
  'wholeloop/build-unreproduced@1': object({ ...run, tried: string, missing: string }),
  'wholeloop/build-remove@1': object({
    ...run,
    removed: array(object({ path: string, kept: boolean })),
    next: string,
  }),
  'wholeloop/build-start@1': object({
    ...run,
    guide: optional(startGuide),
    rules: optional(array(repositoryRule)),
    setup: nullable(object({ command: string, source: string, seconds: number })),
    linked: strings,
    approvals: string,
    verify: string,
    baseline: nullable(baseline),
    lessons: array(lesson),
    sharedSettings: optional(array(object({ slug: string, branch: string }))),
    reopened: boolean,
    configCommit: nullable(string),
    settingsDecision: optional(buildSettingsDecision),
    recovered: optional(boolean),
    branch: string,
    worktree: nullable(string),
    limit: number,
    attempts: number,
    resumed: boolean,
  }),
  'wholeloop/build-update@1': object({
    ...run,
    branch: string,
    base: object({ ref: string, commit: string }),
    upToDate: boolean,
    conflicts: strings,
    reopened: boolean,
  }),
  'wholeloop/check-list@1': union(
    object({
      source: oneOf('none', 'config', 'package.json'),
      checks: array(check),
      /** The file and the convention of each check that nobody declared (#641). */
      conventions: optional(array(object({ check: string, file: string, convention: string }))),
      timeoutSeconds: nullable(number),
    }),
    object({
      slug: string,
      checks: array(check),
      criteria: strings,
      appCriteria: optional(strings),
    }),
  ),
  'wholeloop/check@2': union(
    object({
      ...checkReport,
      unmeasured: optional(goalUnmeasured),
      /** Why the reserved checks said nothing. */
      reservedUnable: optional(string),
      /** What changed again while the checks ran. */
      unsettled: optional(strings),
    }),
    object({
      ...checkReport,
      ignored: optional(ignoredFiles),
      changedByChecks: optional(strings),
      ignoredButTracked: optional(strings),
      format: optional(
        object({
          command: string,
          exitCode: nullable(number),
          changed: strings,
        }),
      ),
      criteria: array(criterionResult),
      sensitivityProblem: optional(string),
      checksChanged: optional(strings),
      altered: optional(array(alteredCheck)),
      goal: optional(goalMeasured),
      reserved: optional(reservedCheck),
      attempt: number,
      limit: nullable(number),
    }),
  ),
  'wholeloop/clean@1': object({
    removed: array(object({ kind: oneOf('branch', 'worktree'), name: string })),
    kept: array(
      object({
        reason: string,
        commits: optional(strings),
        kind: oneOf('branch', 'worktree'),
        name: string,
      }),
    ),
  }),
  'wholeloop/clean-folders@1': object({
    folders: strings,
    open: array(object({ slug: string, phase: string })),
    files: strings,
    removed: strings,
  }),
  'wholeloop/config@1': union(
    object({
      file: string,
      settings: array(
        object({
          key: string,
          value: union(string, number),
          source: oneOf('default', 'file'),
          sourceFile: optional(string),
        }),
      ),
      checks: array(check),
      setup: nullable(object({ command: string, source: string })),
      bindings: optional(array(metricBinding)),
      integrations: optional(array(integrationBinding)),
      unbound: optional(strings),
      headless: optional(array(stepSource)),
      headlessReview: optional(reviewSource),
      reviewAngles: optional(array(angleSource)),
      reviewRefuter: optional(checkSource),
      researchCheck: optional(checkSource),
    }),
    object({ file: string, checks: array(check) }),
  ),
  'wholeloop/config-apply@1': object({
    recipe: string,
    scope: oneOf('repository', 'user'),
    added: array(integrationBinding),
    kept: array(integrationBinding),
  }),
  'wholeloop/config-detect@1': object({
    mcp: array(object({ client: string, server: string })),
    cli: strings,
    dependencies: array(object({ file: string, name: string })),
    proposals: array(recipeProposal),
    recipeCatalog: optional(array(recipeSource)),
    testPaths: optional(strings),
    appStart: optional(string),
    templates: optional(
      array(object({ document: oneOf('spec', 'prd'), file: string, problem: optional(string) })),
    ),
  }),
  'wholeloop/confirm@1': object({ ...run, confirmation: personCheck }),
  'wholeloop/guides@1': guideList,
  'wholeloop/cost@1': union(
    costReport,
    object({ runs: array(costReport), total: costTotal, models: optional(array(modelCost)) }),
  ),
  'wholeloop/cost-difficulty@1': object({
    builds: array(difficultyRow),
    /** Builds with fewer than this say too little about their model. */
    enough: number,
    /** Builds made in a session, for which no model is recorded. */
    inSessions: number,
  }),
  'wholeloop/cost-angles@1': object({
    angles: array(angleRow),
    /** With fewer reviews than this, a row says too little about its model. */
    enough: number,
  }),
  'wholeloop/discover-angles@1': object({
    ...run,
    angles: array(researchAngle),
    /** Questions of the team or of the person that apply only sometimes, and nobody decided yet. */
    undecided: array(object({ angle: string, about: string, when: string, source: string })),
    next: string,
  }),
  'wholeloop/discover-run@1': object({
    ...run,
    angles: array(
      object({
        ...researchAngleFields,
        outcome: oneOf('findings', 'nothing', 'failed', 'waiting'),
        /** Why only the session of the person can ask its source. */
        session: optional(string),
      }),
    ),
    spent: nullable(number),
    budget: number,
    changedCheckout: optional(literal(true)),
    next: string,
  }),
  'wholeloop/discover-finding@1': object({ ...run, ...angleFound }),
  'wholeloop/discover-read@1': object({ ...run, ...angleRead }),
  'wholeloop/discover-check@1': object({
    ...run,
    next: string,
    reason: optional(string),
    spent: nullable(number),
    budget: number,
    standing: budgetStanding,
  }),
  'wholeloop/discover-finish@1': object({
    ...run,
    brief: string,
    spent: nullable(number),
    budget: number,
    standing: budgetStanding,
    /** What the last check said about what is still in the brief. */
    results: optional(briefResults),
    sources: optional(researchSources),
    without: optional(array(doneWithout)),
    found: optional(briefCount),
    next: string,
  }),
  'wholeloop/discover-result@1': object({
    ...run,
    ...checkResultFields,
    /** Present for the second look at one angle, where the check has its name. */
    angle: optional(string),
  }),
  'wholeloop/discover-start@1': object({
    ...run,
    guide: optional(startGuide),
    site: optional(string),
    brief: string,
    sections: array(oneOf('Question', 'Answer', 'Findings', 'Unknowns')),
    budget: number,
    guidance: nullable(string),
    /** What a research usually costs. Null when there is not enough to compare. */
    usually: optional(nullable(keptForecast)),
    /** Present when a place is bound, or when the question leaves one out. */
    sources: optional(array(object({ ...placeFields, unreachable: optional(string) }))),
    required: optional(strings),
    /** Present when each source is asked by its own reader, with the questions of every research. */
    angles: optional(
      object({
        max: number,
        standing: array(
          object({
            angle: string,
            about: string,
            source: string,
            question: string,
            when: optional(string),
            file: string,
          }),
        ),
      }),
    ),
  }),
  'wholeloop/discover-ask@1': object({
    ...run,
    source: string,
    /** Null when the place did not answer. */
    answer: nullable(string),
    /** The answer was longer than what is kept of it. */
    cut: optional(literal(true)),
    problem: optional(string),
    next: string,
  }),
  'wholeloop/discover-verify@1': object({
    ...run,
    check: string,
    ...checkCost.properties,
    results: briefResults,
    sameModel: optional(literal(true)),
    changedCheckout: optional(literal(true)),
    problem: optional(string),
    next: string,
  }),
  'wholeloop/setup@1': setupReport,
  'wholeloop/setup-try@1': setupTrial,
  'wholeloop/doctor@1': object({
    host: optional(oneOf('github', 'gitlab')),
    hostSource: optional(oneOf('setting', 'origin', 'default')),
    hostSignedIn: optional(boolean),
    unreadRules: optional(array(unreadRule)),
    policyRestrictions: optional(strings),
    rules: optional(array(repositoryRule)),
    conflicts: optional(array(ruleConflict)),
    recipes: optional(array(recipeProposal)),
    recipeCatalog: optional(array(recipeSource)),
    headless: optional(array(stepSource)),
    headlessReview: optional(reviewSource),
    reviewAngles: optional(array(angleSource)),
    reviewRefuter: optional(checkSource),
    researchCheck: optional(checkSource),
    clientModules: optional(
      array(object({ id: string, source: string, loaded: boolean, findings: array(finding) })),
    ),
    leftoverWorktrees: optional(array(leftoverWorktree)),
    client: optional(
      object({
        installation: array(finding),
        id: string,
        label: string,
        invocation: string,
        guidance: array(object({ file: string, present: boolean })),
        session: nullable(
          object({
            reason: string,
            ignored: array(clientSession),
            client: string,
            id: string,
          }),
        ),
        records: union(
          object({ state: string }),
          object({
            state: string,
            entries: number,
            lastAt: optional(string),
          }),
        ),
        permissions: strings,
      }),
    ),
    session: optional(
      union(
        object({
          ignored: array(object({ variables: strings, client: string, id: string })),
          reason: string,
          client: string,
          id: string,
        }),
        object({
          ignored: array(object({ variables: strings, client: string, id: string })),
          client: nil,
          id: nil,
          reason: string,
        }),
      ),
    ),
    /** Whose a decision made from here is, and the client that stands in the way (#704). */
    decisions: optional(
      object({
        from: oneOf('session', 'terminal', 'client', 'nowhere'),
        program: optional(string),
      }),
    ),
    ok: boolean,
    findings: array(finding),
    invalidEvents: optional(array(invalidEvent)),
  }),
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
  'wholeloop/error@1': object({ code: oneOf(0, 1, 2, 3, 4), message: string, next: string }),
  'wholeloop/frame-decide@1': object({
    ...run,
    skill: optional(string),
    args: optional(string),
    command: optional(string),
    replaces: optional(object({ decision: frameDecision, note: string })),
    decision: frameDecision,
    note: string,
    heard: heard,
    chain: boolean,
  }),
  /** The best case against one option, for the person to read before they decide (#528). */
  'wholeloop/case-against@1': object({ slug: string, case: opposingCase, next: string }),
  /** What the reader of a case recorded. */
  'wholeloop/case-said@1': object({ slug: string, case: string, recorded: boolean }),
  'wholeloop/frame-start@1': object({
    ...run,
    guide: optional(startGuide),
    site: optional(string),
    from: optional(briefOrigin),
    problem: string,
    sections: array(oneOf('Problem', 'Owner', 'Evidence', 'Unknowns', 'Success measure')),
    guidance: nullable(string),
  }),
  'wholeloop/goal-start@1': object({
    ...run,
    document: string,
    sections: array(oneOf('Goal', 'Measure', 'Guardrails', 'Limits')),
    guidance: nullable(string),
  }),
  'wholeloop/goal-check@1': goalCheck,
  'wholeloop/goal-approve@1': object({
    ...run,
    hash: string,
    terms: goalTerms,
    number: goalAmount,
    heard,
    /** The goal was agreed before, with these terms. */
    already: optional(literal(true)),
    next: string,
  }),
  'wholeloop/goal@1': goalReport,
  'wholeloop/goal-allow@1': object({ ...run, attempt: string, paths: strings, next: string }),
  'wholeloop/goals@1': object({ goals: array(goalSummary) }),
  'wholeloop/install@1': object({
    notes: optional(strings),
    skill: optional(string),
    args: optional(string),
    access: optional(
      object({
        status: oneOf('added', 'already there', 'not changed'),
        file: string,
        folder: string,
        entry: optional(string),
        lines: optional(strings),
      }),
    ),
    ruleFile: optional(string),
    settings: string,
    rule: string,
    status: oneOf('installed', 'updated', 'already installed', 'refused'),
    written: strings,
    removed: optional(strings),
    kept: strings,
    foreign: strings,
    client: string,
    scope: oneOf('user', 'project'),
    dir: string,
  }),
  'wholeloop/learn@1': union(
    object({
      host: optional(oneOf('github', 'gitlab')),
      ...run,
      commented: optional(boolean),
      success,
      decision: nil,
      note: nil,
      rehearsed: literal(true),
      preview: object({ head: string, origin: string }),
      metrics: optional(array(metricReport)),
      toolMetrics: optional(array(toolMetricReport)),
    }),
    object({
      host: optional(oneOf('github', 'gitlab')),
      ...run,
      confirmations: optional(array(personCheck)),
      pendingChecks: optional(array(object({ criterion: string, command: string }))),
      checkpoints: optional(checkpoints),
      followUp: optional(flagRemoval),
      board: optional(boardStanding),
      errors: optional(errorReport),
      follow: optional(object({ skill: string, args: string, command: string })),
      sliceCompleted: optional(string),
      /** The metrics of the decision that had nothing to be compared with. */
      notCompared: optional(strings),
      confirmed: optional(strings),
      replaces: optional(object({ decision: string, note: nullable(string) })),
      heard: optional(heard),
      success,
      decision: nullable(string),
      metrics: optional(array(metricReport)),
      toolMetrics: optional(array(toolMetricReport)),
      note: nullable(string),
    }),
  ),
  // The task that follows a decision, shown before it is made (#648).
  'wholeloop/learn-task@1': object({
    slug: string,
    decision: learnDecision,
    title: string,
    body: string,
    destination: string,
    url: optional(string),
    note: optional(string),
    seen: optional(actionSeen),
  }),
  'wholeloop/board@1': object({
    ...run,
    board,
    destination: boardDestination,
    /** Whether this command changed the board, its text or its recorded address. */
    recorded: boolean,
    /** Why nothing was created although it was asked for. */
    refused: optional(string),
    url: nullable(string),
    evidence: optional(oneOf('observed', 'declared by the person', 'prepared')),
    file: optional(string),
    next: string,
  }),
  'wholeloop/lessons-retire@1': object({ ...run, notes: strings, reason: string }),
  'wholeloop/lessons@1': object({
    lookedFor: strings,
    lessons: array(lesson),
    adopted: array(
      object({
        pattern: string,
        finding: string,
        file: optional(string),
        run: string,
        merged: string,
        mergedAt: string,
        since: number,
        repeated: strings,
        verdict: oneOf('early', 'holding', 'not-helping'),
      }),
    ),
    retired: array(object({ slug: string, notes: strings, reason: optional(string) })),
    /** Levels whose model gave builds to the next one. */
    difficulty: optional(
      array(
        object({
          level: difficultyLevel,
          client: string,
          model: nullable(string),
          builds: number,
          movedUp: number,
          suggestion: optional(string),
        }),
      ),
    ),
    builds: number,
    decisions: number,
    scope: oneOf('all', 'repository'),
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
  'wholeloop/plan-approve@1': object({
    ...run,
    hash: string,
    changed: boolean,
    difficulty: optional(taskDifficulty),
    /** The settings build this level with a client other than the one in use. */
    otherClient: optional(object({ client: string, model: nullable(string), command: string })),
    /** What a build like this one usually costs. Null when there is not enough to compare. */
    usually: optional(nullable(keptForecast)),
    slices: optional(array(slice)),
    scopes: optional(array(scope)),
    changes: optional(
      object({
        added: strings,
        removed: strings,
        /** Set when the revision changed the scopes, or the scope of a slice. */
        scopes: optional(
          object({
            added: strings,
            removed: strings,
            slices: array(
              object({ slug: string, before: nullable(string), after: nullable(string) }),
            ),
          }),
        ),
        dependencies: array(object({ slug: string, before: strings, after: strings })),
        moved: strings,
      }),
    ),
    exploring: optional(nullable(number)),
    writing: optional(nullable(number)),
    spent: optional(nullable(number)),
    budget: optional(number),
    heard: optional(heard),
    policy: optional(policyDecision),
    approvedBy: optional(oneOf('person', 'agent')),
    successOnly: optional(literal(true)),
    next: optional(string),
    chain: optional(boolean),
    skill: optional(string),
    args: optional(string),
    notRehearsed: optional(array(object({ text: string, reasons: strings }))),
    duringBuild: optional(literal(true)),
  }),
  'wholeloop/plan-reserve@1': object({
    ...run,
    folder: string,
    file: string,
    /** Set when it was created now. */
    created: optional(literal(true)),
    rules: strings,
    problems: strings,
    /** Whether the approval of the plan saw these. */
    approved: boolean,
    /** What each rule says about the code of today, with --check. */
    today: optional(
      array(
        object({
          rule: string,
          status: oneOf('fails', 'passes', 'no answer'),
          reason: optional(string),
        }),
      ),
    ),
    last: optional(nullable(reservedOutput)),
    /** How often each rule sent the change back, for the ones that did. */
    told: optional(array(object({ rule: string, times: number }))),
    /** Rules that say a value of their own files. */
    warnings: optional(strings),
    accepted: optional(string),
    extended: optional(literal(true)),
    /** What a model wrote, and what was taken away of it with the reason. */
    written: optional(
      object({
        writer: stepChoice,
        left: array(object({ rule: string, why: string })),
      }),
    ),
    next: optional(string),
  }),
  'wholeloop/plan-check@1': union(
    object({
      ...run,
      approve: nullable(approvePlan),
      approvalHash: optional(string),
      /** Criteria of the tracker item that the spec does not keep word for word. */
      changedCriteria: optional(strings),
      /** Measures of the tracker item that the spec does not keep. */
      changedMeasures: optional(strings),
      personChecks: optional(strings),
      /** Questions of the tracker item that still wait for the person. */
      openQuestions: optional(strings),
      next: string,
      exploring: number,
      writing: number,
      spent: nullable(number),
      budget: number,
      standing: budgetStanding,
    }),
    object({
      ...run,
      next: string,
      approve: optional(approvePlan),
      approvalHash: optional(string),
      /** Criteria of the tracker item that the spec does not keep word for word. */
      changedCriteria: optional(strings),
      /** Measures of the tracker item that the spec does not keep. */
      changedMeasures: optional(strings),
      personChecks: optional(strings),
      /** Questions of the tracker item that still wait for the person. */
      openQuestions: optional(strings),
      reason: optional(string),
      spent: nullable(number),
      budget: number,
      standing: budgetStanding,
    }),
  ),
  'wholeloop/plan-publish@1': object({
    ...run,
    /** Whether this command changed anything where the plan is published. */
    published: boolean,
    /** Why nothing was published although it was asked for. */
    refused: optional(string),
    destination: publicationDestination,
    /** Anyone can read what is published there. */
    public: optional(boolean),
    items: array(
      object({
        slice: optional(string),
        title: string,
        text: string,
        action: oneOf('create', 'update', 'keep', 'leave'),
        /** Why an item is left as it is. */
        reason: optional(string),
        number: optional(number),
        url: optional(string),
        file: optional(string),
      }),
    ),
    /** Published slices that the plan no longer has. The person closes them. */
    dropped: array(object({ slice: string, title: string, url: optional(string) })),
    /** Paths of a computer that the text of the plan names. */
    paths: array(object({ slice: optional(string), path: string })),
    next: string,
  }),
  'wholeloop/plan-start@1': union(
    object({
      host: optional(oneOf('github', 'gitlab')),
      ...planStart,
      guide: optional(startGuide),
      replacedChecks: optional(array(object({ slug: string, script: string, by: string }))),
      proposeSuccess: boolean,
      lessons: array(lesson),
      keptChecks: array(
        object({
          slug: string,
          title: string,
          changed: nullable(strings),
          kept: strings,
        }),
      ),
      kind: literal('change'),
      prd: optional(slicePrd),
      type: workType,
      slice: nullable(
        object({
          initiative: string,
          position: number,
          of: number,
          delivers: string,
          scope: optional(string),
        }),
      ),
      branch: string,
      spec: string,
      checks: array(check),
      baseline: nullable(baseline),
      issueFile: nullable(string),
      issueProblem: nullable(string),
      after: nullable(
        object({
          note: nullable(string),
          impact: optional(array(impactRow)),
          run: string,
          slug: string,
          decision: oneOf('iterate', 'remove'),
        }),
      ),
      /** The error that the fix starts from, with the files of the released change at its place. */
      repairs: optional(object({ run: string, slug: string, error: productError, files: strings })),
      /** The goal that it is an attempt of, with what the earlier ones achieved (#605). */
      goal: optional(object({ slug: string, brief: strings, attempts: array(goalAttempt) })),
      lesson: nullable(adoptedLesson),
    }),
    object({
      host: optional(oneOf('github', 'gitlab')),
      ...planStart,
      kind: literal('initiative'),
      initiative: string,
      missing: optional(strings),
    }),
  ),
  'wholeloop/pr@1': union(
    object({
      host: optional(oneOf('github', 'gitlab')),
      policy: optional(policyDecision),
      rules: optional(array(repositoryRule)),
      reviewers: optional(strings),
      url: string,
      number: number,
      /** What the code host showed after it was asked. */
      seen: optional(actionSeen),
      draft: nullable(boolean),
      existing: literal(true),
      updated: boolean,
      rehearse: nullable(string),
      beforeChange: optional(success),
      metrics: optional(array(metricReport)),
      toolMetrics: optional(array(toolMetricReport)),
      templateProblem: optional(string),
    }),
    object({
      host: optional(oneOf('github', 'gitlab')),
      policy: optional(policyDecision),
      rules: optional(array(repositoryRule)),
      reviewers: optional(strings),
      url: string,
      number: number,
      /** What the code host showed after it was asked. */
      seen: optional(actionSeen),
      draft: boolean,
      existing: literal(false),
      rehearse: nullable(string),
      beforeChange: optional(success),
      metrics: optional(array(metricReport)),
      toolMetrics: optional(array(toolMetricReport)),
      templateProblem: optional(string),
    }),
  ),
  'wholeloop/prepare@1': object({ ...run, handoff: skillHandoff, prepared: optional(preparation) }),
  'wholeloop/release@1': union(
    object({
      host: optional(oneOf('github', 'gitlab')),
      ...run,
      url: string,
      closed: literal(true),
    }),
    object({
      host: optional(oneOf('github', 'gitlab')),
      ...run,
      rules: optional(array(repositoryRule)),
      handoffs: optional(array(skillHandoff)),
      skill: optional(string),
      args: optional(string),
      url: string,
      merge: object({ commit: string, at: string }),
      confirmations: optional(array(personCheck)),
      launch: optional(releaseLaunch),
      rollout: optional(rollout),
      warning: optional(string),
      deployment,
      confirmed: strings,
      unconfirmed: array(object({ text: string, reason: nullable(string) })),
      repository: object({
        clean: optional(string),
        onMergedBranch: boolean,
        behind: nullable(number),
        remoteBranch: nullable(boolean),
        localBranch: nullable(oneOf('merged', 'ahead')),
      }),
      notes: string,
    }),
  ),
  'wholeloop/outcome-start@1': object({
    ...run,
    outcome: string,
    purpose: string,
    change: optional(outsideChange),
    since: optional(string),
    next: string,
  }),
  'wholeloop/pr-start@1': object({
    ...{ slug: string, branch: string, base: string, commit: string, commits: number },
    /** Files of the checkout that were neither checked nor proposed. */
    uncommitted: strings,
    passed: boolean,
    setup: setupTrial.properties.setup,
    checks: setupTrial.properties.checks,
    description: optional(string),
    next: string,
  }),
  /** The notes of a change that wl did not build. */
  'wholeloop/outside-release@1': object({
    host: oneOf('github', 'gitlab'),
    ...run,
    url: nullable(string),
    merge: object({ commit: string, at: string }),
    deployment,
    notes: string,
    next: string,
  }),
  'wholeloop/rollout@1': object({
    ...run,
    rollout,
    bindingProposal: optional(object({ command: string, slice: string })),
    board: optional(boardStanding),
    errors: optional(errorReport),
    handoffs: optional(array(skillHandoff)),
  }),
  'wholeloop/rules@1': object({
    unreadRules: optional(array(unreadRule)),
    policyRestrictions: optional(strings),
    rules: array(repositoryRule),
    conflicts: optional(array(ruleConflict)),
  }),
  'wholeloop/run@1': headlessReport,
  'wholeloop/factory@1': factoryReport,
  'wholeloop/factory-next@1': factoryNext,
  'wholeloop/factory-accept@1': factoryAccept,
  'wholeloop/factory-service@1': factoryServiceReport,
  'wholeloop/factory-service-check@1': factoryServiceCheck,
  'wholeloop/answer@1': answerReport,
  'wholeloop/policy@1': object({
    ...policySummaryFields,
    /** Nothing was granted: this is what the same command would grant. */
    preview: optional(literal(true)),
    usage: policyUsage,
    reach: optional(
      object({
        points: array(object({ point: string, delegated: boolean, detail: string })),
        endpoint: string,
      }),
    ),
    maintenance: optional(array(maintenanceUse)),
    signals: optional(array(signalUse)),
    goals: optional(array(goalUse)),
    variables: optional(policyVariables),
    /** After a grant: how many items a day it is enough for, like the last ones. */
    enough: optional(policyEnough),
    /** The last trial of the environment that the policy requires. */
    isolation: optional(isolationTrial),
    /** The two turns that write the checks which a builder does not see, when some work gets them. */
    reserving: optional(
      object({
        required: boolean,
        for: array(difficultyLevel),
        limit: number,
        writer: stepChoice,
        reader: stepChoice,
        sameModel: optional(literal(true)),
        usually: string,
      }),
    ),
    /** The last trial of this policy in an invented project, and what changed since then. */
    rehearsal: optional(rehearsalStanding),
  }),
  'wholeloop/maintenance@1': object({ routines: array(routineReport) }),
  'wholeloop/maintenance-item@1': object({
    routine: string,
    standing: oneOf('open', 'dismissed'),
    ...proposalFields,
  }),
  'wholeloop/signals@1': signalsReport,
  'wholeloop/signal@1': signalItem,
  'wholeloop/signal-explained@1': signalExplained,
  'wholeloop/policy-rehearsal@1': rehearsal,
  'wholeloop/policy-report@1': object({
    ...policySummaryFields,
    decisions: array(object({ slug: string, ...policyRecordFields })),
    /** What it decided once a pull request was ready. */
    later: optional(array(object({ slug: string, ...laterRecordFields }))),
    /** What each change of the policy did that others see, and what was seen after it. */
    seen: optional(array(object({ slug: string, seen: actionSeenRecord }))),
  }),
  'wholeloop/review@1': object({
    review: reviewSession,
    rules: optional(array(repositoryRule)),
    next: optional(string),
  }),
  'wholeloop/review-angles@1': object({ angles: array(angleEntry), problems: strings }),
  'wholeloop/review-run@1': object({
    review: reviewSession,
    result: reviewResult,
    /** The build that this review holds back, with every round that it had (#523). */
    gate: optional(gateState),
    standing: optional(oneOf('review', 'correct', 'stopped', 'passed')),
    next: optional(string),
  }),
  /** Every angle of the review of a plan, and what follows (#527). */
  'wholeloop/plan-review@1': object({
    ...run,
    review: reviewSession,
    result: reviewResult,
    reviews: planReviews,
    standing: optional(oneOf('review', 'correct', 'question', 'stopped', 'passed')),
    /** What wl added to the open questions of the text. */
    asked: optional(strings),
    next: string,
  }),
  'wholeloop/review-accept@1': object({ ...run, accepted: acceptedReview }),
  'wholeloop/pr-status@1': object({
    ...run,
    host: optional(oneOf('github', 'gitlab')),
    observation: prObservation,
  }),
  'wholeloop/policy-review@1': object({ ...run, review: reviewEvidence }),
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
        reserveCosts: optional(array(checkCost)),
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
  'wholeloop/repo-moved@1': object({
    from: string,
    to: string,
    runs: number,
    repaired: strings,
    failed: strings,
  }),
  // The version 2 of the other names its documents one by one, and whoever reads it knows only those.
  'wholeloop/signal-template@1': object({
    source: oneOf('shared', 'repository', 'project', 'user', 'built-in'),
    file: optional(string),
    text: string,
  }),
  'wholeloop/template@2': object({
    document: oneOf('spec', 'prd', 'pull-request', 'issue'),
    source: oneOf('shared', 'repository', 'project', 'user', 'built-in'),
    file: optional(string),
    text: string,
  }),
  'wholeloop/view@1': viewReport,
  'wholeloop/proof@1': proofReport,
  'wholeloop/proof-check@1': proofCheckReport,
  'wholeloop/tour@1': tourReport,
  'wholeloop/uninstall@1': object({
    removed: optional(strings),
    kept: optional(strings),
    access: optional(object({ file: string, status: oneOf('removed', 'kept') })),
    client: string,
    scope: oneOf('user', 'project'),
    dir: string,
    installed: boolean,
  }),
}

export type OutputName = keyof typeof outputSchemas
export type OutputPayload<N extends OutputName> = Value<(typeof outputSchemas)[N], true>
export type JsonOutput<N extends OutputName> = N extends OutputName
  ? OutputPayload<N> & { schema: N }
  : never
