// What wl build prints.

import { startGuide } from '../guides.js'
import { policyDecision } from '../policy.js'
import { repositoryRule } from '../rules.js'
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
import { baseline, buildSettingsDecision, criterionResult, strings } from '../shared.js'
import { lastCheck, lesson, run } from './common.js'

export const buildOutputs = {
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
}
