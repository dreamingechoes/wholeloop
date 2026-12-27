// How the results of a check follow its brief (#456). A result belongs to the words that were
// checked, so it stays until its finding changes or a later check replaces it.
import type { briefResults, SourceResult } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import { choiceName } from '../run/choice.js'
import { type BriefCheck, LOOKED } from '../state/brief-check.js'

export type BriefResults = Value<typeof briefResults, true>

const UNFINISHED = 'The check did not finish.'

/** What people and later steps read: nothing recorded means unchecked, with the reason. */
export function resultsOf({ answer, findings }: BriefCheck): Value<typeof briefResults> {
  const shown = ({ result, note }: { result?: SourceResult; note?: string }) => ({
    result: result ?? ('unchecked' as const),
    ...(result ? (note ? { note } : {}) : { note: note ?? UNFINISHED }),
  })
  return {
    answer: shown(answer),
    findings: findings.map((entry) => ({ finding: entry.finding, ...shown(entry) })),
  }
}

/** Whether something in the brief has no recorded result. */
export const uncheckedIn = (check: BriefCheck | undefined) =>
  !check?.answer.result || check.findings.some(({ result }) => !result)

const ORDER = ['unsupported', 'unchecked', 'supported'] as const

/** How many results of each kind there are, from the best to the worst. */
export const tally = (results: readonly { result: SourceResult }[]) =>
  ORDER.flatMap((result) => {
    const count = results.filter((entry) => entry.result === result).length
    return count ? [`${count} ${result}`] : []
  }).join(', ')

/** The results before the brief itself, with what does not hold first. */
export function resultLines(
  by: Pick<BriefCheck, 'id' | 'client' | 'model'>,
  { answer, findings }: BriefResults,
): string[] {
  return [
    `Checked by ${by.id === LOOKED ? by.client : choiceName(by)}. Findings: ${tally(findings)}. It is advice, and the brief can still be used.`,
    `Answer, ${answer.result}${answer.note && answer.result !== 'supported' ? `: ${answer.note}` : '.'}`,
    ...ORDER.flatMap((wanted) =>
      findings.flatMap(({ finding, result, note }, index) =>
        result === wanted
          ? [
              `${index + 1}, ${result}: ${finding}`,
              ...(note && result !== 'supported' ? [`   ${note}`] : []),
            ]
          : [],
      ),
    ),
  ]
}
