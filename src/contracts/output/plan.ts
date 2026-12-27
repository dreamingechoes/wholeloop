// What wl frame and wl plan print, and the cases against their decisions.

import { opposingCase } from '../against.js'
import { approvePlan } from '../approval.js'
import { impactRow } from '../checkpoints.js'
import { keptForecast } from '../forecast.js'
import { goalAttempt } from '../goal.js'
import { startGuide } from '../guides.js'
import { stepChoice } from '../headless.js'
import { policyDecision } from '../policy.js'
import { productError } from '../product-errors.js'
import { publicationDestination } from '../publication.js'
import { briefResults } from '../research.js'
import { repositoryRule, skillHandoff } from '../rules.js'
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
} from '../schema.js'
import {
  adoptedLesson,
  baseline,
  frameDecision,
  heard,
  reservedOutput,
  scope,
  slice,
  strings,
  taskDifficulty,
  workType,
} from '../shared.js'
import { budgetStanding, check, lesson, run } from './common.js'

const writingMedian = object({ median: number, plans: number })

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

export const planOutputs = {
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
}
