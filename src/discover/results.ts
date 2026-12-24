// How the results of a check follow its brief (#456). A result belongs to the words that were
// checked, so it stays until its finding changes or a later check replaces it.
import type { briefCheck, briefResults, SourceResult } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import { choiceName } from '../run/choice.js'
import type { RunEvent } from '../state/events.js'

export type BriefCheck = Value<typeof briefCheck>
export type BriefResults = Value<typeof briefResults, true>
type Recorded<T extends RunEvent['type']> = Extract<RunEvent, { type: T }>

const CHANGED = 'It changed after the last check.'
const UNFINISHED = 'The check did not finish.'

/** The same check over new words: what did not change keeps its result. */
export function carried(
  check: BriefCheck,
  { answer, findings }: { answer: string; findings: readonly string[] },
): BriefCheck {
  const known = new Map(check.findings.map((entry) => [entry.finding, entry]))
  const next = findings.map((finding) => known.get(finding) ?? { finding, note: CHANGED })
  // The answer is judged against the findings, so it is open again when any of them changes.
  const same =
    check.answer.text === answer &&
    findings.length === check.findings.length &&
    findings.every((finding) => known.has(finding))
  return {
    ...check,
    findings: next,
    answer: same ? check.answer : { text: answer, note: CHANGED },
  }
}

const open = <T extends { result?: SourceResult; note?: string }>(entry: T, note?: string): T => {
  if (entry.result) return entry
  const { note: _, ...rest } = entry
  return { ...rest, ...(note ? { note } : {}) } as T
}

export function started(
  previous: BriefCheck | undefined,
  { check, client, model, answer, findings, at }: Recorded<'discover.verifying'>,
): BriefCheck {
  const empty: BriefCheck = {
    id: check,
    at,
    client,
    model,
    answer: { text: answer },
    findings: findings.map((finding) => ({ finding })),
  }
  if (!previous) return empty
  const kept = carried(previous, { answer, findings })
  return {
    ...empty,
    answer: open(kept.answer),
    findings: kept.findings.map((entry) => open(entry)),
  }
}

export function withResult(
  check: BriefCheck,
  { finding, result, note }: Recorded<'discover.result'>,
): BriefCheck {
  const entry = { result, ...(note ? { note } : {}) }
  if (finding === null) return { ...check, answer: { text: check.answer.text, ...entry } }
  return {
    ...check,
    findings: check.findings.map((known, index) =>
      index === finding - 1 ? { finding: known.finding, ...entry } : known,
    ),
  }
}

export const ended = (
  check: BriefCheck,
  { problem, at }: Recorded<'discover.verified'>,
): BriefCheck => ({
  ...check,
  ended: at,
  answer: open(check.answer, problem),
  findings: check.findings.map((entry) => open(entry, problem)),
})

/** The check that stands for the second look of a research from several angles (#526). */
export const LOOKED = 'angles'
/** What the readers of a research said about each finding, read as any other check of a brief. */
export function lookedAt(
  { by, results }: NonNullable<Recorded<'discover.finished'>['looked']>,
  at: string,
  answer: string,
): BriefCheck {
  const of = ({ result, note }: { result: SourceResult; note?: string }) => ({
    ...(result === 'unchecked' ? {} : { result }),
    ...(note ? { note } : {}),
  })
  return {
    ...{ id: LOOKED, at, ended: at, client: by, model: null },
    answer: { text: answer, ...of(results.answer) },
    findings: results.findings.map(({ finding, ...entry }) => ({ finding, ...of(entry) })),
  }
}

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
