// A person's Success observation must be recorded before judging the outcome.
// A stated reason for an unchecked observation remains part of their decision.

import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { RunState } from '../state/run-state.js'

/**
 * What only a person can look at and nobody confirmed yet, each with the command that records it.
 */
export function pendingSuccessChecks(spec: string, run: RunState) {
  const confirmed = new Set((run.confirmations ?? []).map(({ criterion }) => criterion))
  return criterionLines(parseSpec(spec).sections.get(SUCCESS) ?? '').flatMap((line) =>
    parseSuccessCriterion(line)?.checks.some(({ kind }) => kind === 'person') &&
    !confirmed.has(line)
      ? [
          {
            criterion: line,
            command: `wl confirm ${run.slug} '${line.replaceAll("'", "'\\''")}' --note "<what the person saw>"`,
          },
        ]
      : [],
  )
}

/** What only a person can look at and nobody confirmed yet, as a list of things to run. */
export const successCheckLines = (checks: ReturnType<typeof pendingSuccessChecks>) =>
  checks.map(({ command }) => `Run ${command}.`)

/** Refuses a decision while those are open, unless its note says why they were not checked. */
export function requireSuccessChecks(
  checks: ReturnType<typeof pendingSuccessChecks>,
  note?: string,
) {
  if (checks.length && !/\bnot checked(?:\s+because\s+|:\s*)\S.{2,}/i.test(note ?? ''))
    throw new CliError(
      ['The person has unconfirmed Success checks.', ...successCheckLines(checks)].join('\n'),
      EXIT.refused,
      'record their checks, or include their reason why they were not checked in the decision note as Not checked: <reason>.',
    )
}
