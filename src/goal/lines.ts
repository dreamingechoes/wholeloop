// What wl says about an attempt of a goal, the same after a check, in the log and in a pull request (#605).
import type { GoalMeasured, GoalNumber, GoalUnmeasured } from '../state/goals.js'
import type { RunState } from '../state/run-state.js'
import { amountOf, pairText, targetText } from './standing.js'

/** What the numbers mean for the change, the broken guardrails first. */
export function measuredLines({
  goal,
  result,
  before,
  after,
  broken = [],
}: GoalMeasured): string[] {
  const numbers = `${after.measure.metric} ${pairText(amountOf(before.measure), amountOf(after.measure))}`
  const guards = after.guardrails
    .filter(({ metric }) => broken.includes(metric))
    .map((number) => {
      const was = before.guardrails.find(({ metric }) => metric === number.metric)
      const already = was?.met === false ? ' It was broken before this change too.' : ''
      return `✗ ${number.metric} ${pairText(was && amountOf(was), amountOf(number))}, and it has to stay ${targetText(number.target)}.${already}`
    })
  const verdict = {
    gain: `✓ It helps ${goal.slug}: ${numbers}.`,
    'no gain': `✗ It does not help ${goal.slug} enough: ${numbers}.`,
    worse: `✗ It takes ${goal.slug} further away: ${numbers}.`,
    guardrail: `  ${numbers}.`,
  }[result]
  return [...guards, verdict]
}

/** The goal behind an attempt and what it moved, for the lists that have one line for each run. */
export const goalNote = ({ goalOf, lastCheck }: Pick<RunState, 'goalOf' | 'lastCheck'>): string => {
  if (!goalOf) return ''
  const measured = lastCheck?.goal
  const moved =
    measured && pairText(amountOf(measured.before.measure), amountOf(measured.after.measure))
  return `goal ${goalOf.slug}${moved ? `, ${moved}` : ''}`
}

/**
 * What to do when nobody knows whether an attempt helped. Only the person can let one through that
 * changed the measure.
 */
export function unmeasuredNext({ slug }: RunState, { goal, kind }: GoalUnmeasured): string {
  return kind === 'measure changed'
    ? `take those changes back and check again. Or ask the person, who can let it with wl goal ${goal.slug} --allow ${slug}.`
    : `if this change broke it, correct the change and check again. Otherwise stop, and ask the person.`
}

/** Why nobody knows the number of a goal. */
export const unmeasuredText = ({ goal, kind, detail }: GoalUnmeasured): string =>
  kind === 'measure changed'
    ? `The change edits how ${goal.slug} is measured: ${detail}.`
    : `Nobody knows whether the change helps ${goal.slug}: ${detail.replace(/\.$/, '')}.`

/** The way out of an attempt whose idea turns out to be none, for a turn that nobody watches (#606). */
export const hopelessLine = (slug: string): string =>
  `When no change can move the number without breaking a guardrail or changing how it is read, do not force one and do not ask. Run wl drop ${slug} "<why nothing can>" and end the turn.`

const FOR_GOAL = 'Measured for its goal'

/**
 * The numbers of a goal before and after one of its attempts, for whoever reviews it or reads what
 * was released.
 */
export function proposedLines(run: Pick<RunState, 'lastCheck'>): string[] {
  const measured = run.lastCheck?.goal
  if (!measured) return []
  const { before, after } = measured
  const pair = (number: GoalNumber, was: GoalNumber | undefined) =>
    `**${number.metric}** ${pairText(was && amountOf(was), amountOf(number))}`
  return [
    `## ${FOR_GOAL}`,
    '`wl` read these numbers with the same command before and after the change:',
    '',
    `- ${pair(after.measure, before.measure)}. The goal is ${targetText(after.measure.target)}${after.measure.met ? ', and this reaches it' : ''}.`,
    ...after.guardrails.map(
      (number) =>
        `- ${pair(
          number,
          before.guardrails.find(({ metric }) => metric === number.metric),
        )}, and it has to stay ${targetText(number.target)}.`,
    ),
    '',
  ]
}
