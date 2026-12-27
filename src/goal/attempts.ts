// What each change that was made for a goal achieved, from its own record (#605). Nothing is kept twice,
// so an interruption cannot lose an attempt or count it again.
import type { ImpactRow } from '../learn/impact.js'
import { meetsTarget } from '../metrics/value.js'
import { oneLine } from '../shared/text.js'
import type { GoalAmount, GoalAttempt, GoalNumber, GoalReading, GoalState } from '../state/goals.js'
import type { RunState } from '../state/run-state.js'
import { gainOf } from './gain.js'
import { type Baseline, baselineFor } from './measure.js'
import { amountOf, pairText } from './standing.js'

/**
 * A plan that the person dropped before its build is an idea, and says nothing about the goal. One of the
 * factory was paid for, and without counting it a goal that nobody can reach would never end (#606).
 */
const tried = ({ phase, buildStartedAt, goalOf }: RunState) =>
  phase !== 'dropped' || buildStartedAt !== null || goalOf?.policy !== undefined

/** The first numbers that were read after a release. Later ones can be from other changes. */
export const releasedRows = (run: RunState): readonly ImpactRow[] | undefined =>
  run.checkpoints?.history[0]?.impact ?? run.impact

/** A relative target of the goal looks at its first number, and not at the one before this change. */
const numberFrom = (row: ImpactRow, target: string, baseline: Baseline): GoalNumber => ({
  ...{ metric: row.metric, target, value: row.value },
  met: meetsTarget(row, baselineFor(baseline, row.metric) ?? row, target),
  ...(row.unit ? { unit: row.unit } : {}),
  state: row.state === 'value' ? 'value' : row.state === 'no data yet' ? 'no data' : 'failed',
  ...{ channel: row.channel, evidence: row.evidence },
})

/** What the release of an attempt says of its goal, when it has every number that the goal needs. */
export function releasedReading(goal: GoalState, run: RunState): GoalReading | null {
  const rows = releasedRows(run)
  const terms = goal.agreed?.terms
  if (!rows || !terms) return null
  const [measure, ...guardrails] = [terms.measure, ...terms.guardrails].flatMap(
    ({ metric, target }) => {
      const row = rows.find((known) => known.metric === metric)
      return row ? [numberFrom(row, target, goal.readings[0])] : []
    },
  )
  if (!measure || guardrails.length < terms.guardrails.length) return null
  const at = run.checkpoints?.history[0]?.recordedAt ?? run.updatedAt
  return { at, measure, guardrails }
}

type Outcome = Pick<GoalAttempt, 'result' | 'text' | 'before' | 'after'>

const NOT_PROPOSED = {
  'no gain': 'less than the smallest gain',
  worse: 'the number got worse',
  guardrail: 'a guardrail broke',
  gain: '',
}

/** Why the change of a measured attempt goes no further. */
export function notProposed(run: RunState, gain?: string): string {
  const measured = run.lastCheck?.goal
  if (!measured) return 'not proposed'
  const { result, broken = [] } = measured
  const why =
    result === 'guardrail'
      ? `${broken.join(' and ')} broke`
      : `${NOT_PROPOSED[result]}${result === 'no gain' && gain ? ` of ${gain}` : ''}`
  return why ? `not proposed: ${why}` : 'not proposed'
}

/** What the code host last said of its pull request, which the factory asks at each pass. */
const requestOf = ({ pr, prObservation: seen }: RunState) =>
  pr && seen?.url === pr.url ? seen : undefined

/** Why a pull request was closed: the last words there of somebody who can write to the repository. */
function whyClosed(run: RunState): string {
  const last = requestOf(run)
    ?.comments.filter(({ writes, body }) => writes && body.trim())
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1)
  return last ? `closed without merging: ${oneLine(last.body, 160)}` : 'closed without merging'
}

function onCommit(run: RunState, gain: string): Outcome {
  const measured = run.lastCheck?.goal
  const numbers = measured
    ? { before: amountOf(measured.before.measure), after: amountOf(measured.after.measure) }
    : {}
  if (run.merge || requestOf(run)?.state === 'MERGED')
    return { ...numbers, result: measured ? 'gain' : 'unknown', text: 'merged' }
  if (run.integrated) return { ...numbers, result: 'gain', text: 'integrated' }
  // One that is proposed already waits for whoever reviews it, whatever a follow-up measured.
  if (measured && measured.result !== 'gain' && !run.pr && usedUp(run))
    return { ...numbers, result: 'none', text: notProposed(run, gain) }
  if (run.phase === 'closed') return { ...numbers, result: 'none', text: whyClosed(run) }
  if (run.phase === 'dropped')
    return { ...numbers, result: 'none', text: `dropped: ${run.dropReason ?? 'no reason given'}` }
  if (run.ended) return { ...numbers, result: 'unknown', text: 'ended before its merge' }
  return { ...numbers, result: 'open', text: run.phase }
}

/** The build has no attempts left, whether or not somebody recorded that this ends it. */
export const usedUp = (run: RunState): boolean =>
  run.phase === 'dropped' ||
  run.phase === 'blocked' ||
  (run.phase === 'building' && run.limit !== null && run.attempts >= run.limit)

function afterRelease(goal: GoalState, run: RunState, before: GoalAmount | undefined): Outcome {
  const terms = goal.agreed?.terms
  const reading = releasedReading(goal, run)
  const start = before ? { before } : {}
  if (!run.merge && requestOf(run)?.state === 'MERGED')
    return { ...start, result: 'open', text: MERGED }
  if (!run.merge) return { ...onCommit(run, ''), ...start }
  if (!reading || !terms || reading.measure.value === null)
    return run.learned
      ? { ...start, result: 'unknown', text: 'released, and its number was not read' }
      : { ...start, result: 'open', text: 'released, and waits for its number' }
  const after = amountOf(reading.measure)
  const broken = reading.guardrails.filter(({ met }) => met === false).map(({ metric }) => metric)
  const { result } = gainOf(terms, before, reading)
  return {
    ...start,
    after,
    result: result === 'gain' ? 'gain' : 'none',
    text: broken.length
      ? `released: ${broken.join(' and ')} broke`
      : result === 'gain'
        ? 'released'
        : `released: ${NOT_PROPOSED[result]}`,
  }
}

/** The code host has it, and its release is not recorded. */
const MERGED = 'merged, and waits for its release'

/** What an attempt needs before the goal can go on. */
export function openNext({ slug, text }: GoalAttempt): string {
  if (text === MERGED) return `record its release with wl release ${slug}`
  if (text === 'in review')
    return `once its pull request is merged, record it with wl release ${slug}`
  if (text.startsWith('released')) return `read its number with wl learn ${slug} when it is due`
  return `go on with ${slug}, or end it with wl drop ${slug} "<why>"`
}

/** Every attempt for a goal, the first one first. */
export function attemptsOf(
  goal: GoalState,
  runs: readonly RunState[],
  titleOf: (run: RunState) => string = ({ slug }) => slug,
): GoalAttempt[] {
  const terms = goal.agreed?.terms
  const mine = runs
    .filter((run) => run.goalOf?.run === goal.id && tried(run))
    .sort((a, b) => (a.goalOf?.at ?? '').localeCompare(b.goalOf?.at ?? ''))
  let last = goal.readings[0] && amountOf(goal.readings[0].measure)
  return mine.map((run) => {
    const outcome =
      terms?.read === 'after each release'
        ? afterRelease(goal, run, last)
        : onCommit(run, terms ? `${terms.gain}${terms.gainUnit ? ` ${terms.gainUnit}` : ''}` : '')
    if (outcome.after && terms?.read === 'after each release') last = outcome.after
    return {
      ...{ run: run.id, slug: run.slug, title: titleOf(run), at: run.goalOf?.at ?? run.updatedAt },
      ...outcome,
      proposed: run.pr !== null || run.merge !== null || run.integrated !== undefined,
    }
  })
}

/** One line for each attempt, in columns. */
export function attemptLines(attempts: readonly GoalAttempt[], from = 1): string[] {
  const wide = (texts: string[]) => Math.max(0, ...texts.map((text) => text.length))
  const pairs = attempts.map(({ before, after }) => pairText(before, after))
  const [slugs, numbers] = [wide(attempts.map(({ slug }) => slug)), wide(pairs)]
  return attempts.map(({ slug, text }, index) =>
    `  ${from + index}  ${slug.padEnd(slugs)}  ${(pairs[index] ?? '').padEnd(numbers)}  ${text}`.trimEnd(),
  )
}
