// What wl check and wl confirm print.

import { personCheck } from '../confirm.js'
import { goalMeasured, goalUnmeasured } from '../goal.js'
import {
  array,
  boolean,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  union,
} from '../schema.js'
import { alteredCheck, criterionResult, ignoredFiles, reservedCheck, strings } from '../shared.js'
import { check, run } from './common.js'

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

export const checkOutputs = {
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
  'wholeloop/confirm@1': object({ ...run, confirmation: personCheck }),
}
