// What wl learn and wl lessons print.

import { board, boardDestination, boardStanding } from '../board.js'
import { checkpoints, flagRemoval } from '../checkpoints.js'
import { personCheck } from '../confirm.js'
import { metricReport, toolMetricReport } from '../metrics.js'
import { errorReport } from '../product-errors.js'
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
} from '../schema.js'
import { actionSeen } from '../seen.js'
import { difficultyLevel, heard, learnDecision, strings } from '../shared.js'
import { lesson, run, success } from './common.js'

export const learnOutputs = {
  'wholeloop/error@1': object({ code: oneOf(0, 1, 2, 3, 4), message: string, next: string }),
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
}
