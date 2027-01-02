// What the output of several commands has in common.

import { goalMeasured } from '../goal.js'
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
import {
  alteredCheck,
  checkResult,
  criterionResult,
  ignoredFiles,
  rehearsalResult,
  reservedCheck,
  runLink,
  strings,
} from '../shared.js'

export const run = runLink.properties

export const check = object({ name: string, command: string })

export const lastCheck = object({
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

export const leftoverWorktree = object({
  path: string,
  command: string,
  clean: optional(string),
  uncommitted: optional(strings),
})

export const lesson = object({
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

export const budgetStanding = oneOf('unknown', 'under', 'near', 'over')

export const invalidEvent = object({ run: string, line: number, cut: optional(literal(true)) })

export const success = array(rehearsalResult)
