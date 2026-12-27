// What wl prints from the pull request to the rollout of a change.

import { boardStanding } from '../board.js'
import { personCheck } from '../confirm.js'
import { metricReport, toolMetricReport } from '../metrics.js'
import { outsideChange } from '../outcome.js'
import { policyDecision } from '../policy.js'
import { errorReport } from '../product-errors.js'
import { prObservation } from '../review.js'
import { releaseLaunch, rollout } from '../rollout.js'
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
import { actionSeen } from '../seen.js'
import { setupTrial } from '../setup.js'
import { deployment, strings } from '../shared.js'
import { run, success } from './common.js'

export const pullRequestOutputs = {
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
  'wholeloop/pr-status@1': object({
    ...run,
    host: optional(oneOf('github', 'gitlab')),
    observation: prObservation,
  }),
}
