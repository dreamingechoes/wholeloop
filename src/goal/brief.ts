// What a plan starts from when it is an attempt of a goal (#605): where the number is, what is left and
// what was tried. It stays short however many attempts there are, because every plan pays for reading it.

import { amountText } from '../metrics/value.js'
import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { parseSpec, type Spec, SUCCESS } from '../plan/spec.js'
import { CliError, EXIT } from '../shared/errors.js'
import { changedFiles } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { andList, oneLine } from '../shared/text.js'
import { findGoal, type GoalAttempt, type GoalState, listGoals } from '../state/goals.js'
import type { RunState } from '../state/run-state.js'
import { noRunNamed } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { openNext } from './attempts.js'
import { type History, historyOf } from './history.js'
import { patienceOf } from './settings.js'
import { amountOf, pairText, summaryOf, targetText } from './standing.js'
import { editedGoal } from './written.js'

export const ATTEMPT_FILE = 'attempt.md'
/** The section of a spec that says what the attempt should move, and why. */
export const EXPECTED = 'Expected gain'

/** Older attempts are counted, and only these are told. */
const TOLD = 5
const LINE = 160
const FILES = 4

/** What one attempt tried and changed, in at most two lines. */
function told({
  attempt,
  run,
  store,
  root,
}: {
  attempt: GoalAttempt
  run: RunState | undefined
  store: string
  root: string
}) {
  const aim =
    parseSpec(readRunFile(store, run?.id ?? '', 'spec.md') ?? '').sections.get('Goal') ?? ''
  const commit = run?.merge?.commit ?? run?.commit ?? run?.branch
  const files = commit ? (changedFiles(root, commit) ?? []) : []
  const numbers = pairText(attempt.before, attempt.after)
  const rest = files.length > FILES ? ` and ${files.length - FILES} more` : ''
  return [
    `- ${attempt.slug}: ${numbers ? `${numbers}, ` : ''}${oneLine(attempt.text, LINE)}.`,
    ...(aim || files.length
      ? [
          `  ${[aim && `Tried: ${oneLine(aim, LINE)}`, files.length && `Changed: ${files.slice(0, FILES).join(', ')}${rest}.`].filter(Boolean).join(' ')}`,
        ]
      : []),
  ]
}

export function briefOf({ goal, attempts, runs }: History, store: string, root: string): string[] {
  const { agreed, readings, idea } = goal
  if (!agreed) return []
  const { terms } = agreed
  const { number } = summaryOf(goal, attempts)
  const first = readings[0]
  const from =
    first && number && first.measure.value !== number.value
      ? `, from ${amountText(amountOf(first.measure))}`
      : ''
  const recent = attempts.slice(-TOLD)
  const older = attempts.length - recent.length
  const used = attempts.filter(({ at }) => goal.since !== null && at >= goal.since).length
  return [
    `Goal ${goal.slug}: ${oneLine(terms.goal, 2 * LINE)}`,
    `Now ${terms.measure.metric} is ${number ? amountText(number) : 'not read yet'}${from}. The goal is ${targetText(terms.measure.target)}, and a gain of less than ${terms.gain}${terms.gainUnit ? ` ${terms.gainUnit}` : ''} does not count.`,
    ...terms.guardrails.map(({ metric, target }) => `${metric} has to stay ${targetText(target)}.`),
    `This is attempt ${used + 1} of ${terms.attempts}, until ${terms.until}.`,
    ...(idea ? [`The person wants to try: ${oneLine(idea, 2 * LINE)}`] : []),
    ...(attempts.length
      ? [
          `Earlier attempts${older ? `, the last ${recent.length} of ${attempts.length}` : ''}. Do not repeat what did not help:`,
          ...recent.flatMap((attempt) =>
            told({ attempt, run: runs.find(({ id }) => id === attempt.run), store, root }),
          ),
        ]
      : []),
    ...(terms.files?.length
      ? [`Leave how it is measured as it is: ${terms.files.map(({ path }) => path).join(', ')}.`]
      : []),
    `The spec needs a ## ${EXPECTED} section: how much ${terms.measure.metric} should move, and why.`,
    ...(terms.read === 'after each release'
      ? [
          'Copy these lines into its ## Success section, because the number is read after the release:',
          ...successLines(goal),
        ]
      : []),
  ]
}

/** The checks that let the release of an attempt say what it moved. */
const successLines = ({ agreed }: GoalState): string[] =>
  agreed
    ? [agreed.terms.measure, ...agreed.terms.guardrails].map(
        ({ metric, target }) =>
          `- [ ] ${metric} moves as its goal needs — checked by metric "${metric}" ${target}`,
      )
    : []

/** Everything that a plan for a goal needs, or why it cannot start now. */
export function startAttempt(
  { root, store }: { root: string; store: string },
  slug: string,
  io: Io,
) {
  const goal = findGoal(store, root, slug)
  if (!goal)
    throw noRunNamed(slug, {
      what: 'goal *',
      next: 'wl goal lists them.',
      among: listGoals(store, root),
    })
  const history = historyOf(store, root, goal)
  const now = io.clock?.now() ?? Date.now()
  const { state, ended } = summaryOf(goal, history.attempts, now, patienceOf(root))
  if (state === 'proposed')
    throw new CliError(
      `${slug} is not agreed yet.`,
      EXIT.refused,
      `run wl goal check ${slug}, and ask the person to agree it.`,
    )
  const edited = editedGoal({ root, store }, goal, now)
  if (edited)
    throw new CliError(
      `The document of ${slug} changed ${andList(edited.parts)}, and the person has not agreed it.`,
      EXIT.refused,
      `run wl goal check ${slug} and ask the person, or put back what it said.`,
    )
  const open = history.attempts.find(({ result }) => result === 'open')
  // Two at once would share one number, and nobody could say which of them moved it.
  if (open)
    throw new CliError(
      `${slug} has an attempt that is not over: ${open.slug}, ${open.text}.`,
      EXIT.refused,
      `${openNext(open)}.`,
    )
  if (state === 'ended')
    throw new CliError(
      `${slug} is over: ${ended}.`,
      EXIT.refused,
      `wl goal ${slug} says how to go on with it.`,
    )
  return {
    ...{ run: goal.id, slug, attempts: history.attempts },
    lines: briefOf(history, store, root),
  }
}

/** What the spec of an attempt has to say, so that its result can be compared with something. */
export function attemptPlanProblems(store: string, run: RunState, spec: Spec): string[] {
  const { goalOf } = run
  if (!goalOf) return []
  const goal = listGoals(store, run.repo).find(({ id }) => id === goalOf.run)
  const terms = goal?.agreed?.terms
  if (!goal || !terms) return []
  const problems: string[] = []
  if (!spec.sections.get(EXPECTED)?.trim())
    problems.push(
      `Say in ## ${EXPECTED} how much ${terms.measure.metric} should move for the goal ${goal.slug}, and why.`,
    )
  if (terms.read !== 'after each release') return problems
  const read = new Set(
    criterionLines(spec.sections.get(SUCCESS) ?? '').flatMap((line) =>
      (parseSuccessCriterion(line)?.checks ?? []).flatMap((check) =>
        check.kind === 'metric' ? [check.name] : [],
      ),
    ),
  )
  const missing = successLines(goal).filter(
    (_line, index) => !read.has([terms.measure, ...terms.guardrails][index]?.metric ?? ''),
  )
  if (missing.length)
    problems.push(
      `The number of ${goal.slug} is read after the release. Add to ## ${SUCCESS}:\n${missing.join('\n')}`,
    )
  return problems
}
