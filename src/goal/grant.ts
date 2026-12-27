// How many attempts at a goal a policy lets the factory start (#606). The recorded runs are counted each
// time, so a restart, a second lane or a new grant cannot start more than the person allowed.

import type { goalUse } from '../contracts/goal.js'
import type { Value } from '../contracts/schema.js'
import type { Policy } from '../policy/policy.js'
import { CliError, EXIT } from '../shared/errors.js'
import { andList } from '../shared/text.js'
import { findGoal, type GoalState, listGoals } from '../state/goals.js'
import type { RunState } from '../state/run-state.js'
import { listRuns, noRunNamed } from '../state/runs.js'
import { attemptsOf } from './attempts.js'
import { patienceOf } from './settings.js'
import { standingText, summaryOf } from './standing.js'
import { editedGoal } from './written.js'

export interface Place {
  root: string
  store: string
}
type Granted = NonNullable<Policy['goals']>[number]
export type GoalUse = Value<typeof goalUse>
const WEEK = 7 * 86_400_000
const GRANT_AGAIN = 'Look at it with wl goal, and grant a policy again.'

/** Pins a goal to what the person can see now. */
export function grantGoal({ root, store }: Place, slug: string, limit: number): Granted {
  const goal = findGoal(store, root, slug)
  if (!goal)
    throw noRunNamed(slug, {
      what: 'goal *',
      next: 'wl goal lists them.',
      among: listGoals(store, root),
    })
  const refuse = (message: string, next: string): never => {
    throw new CliError(message, EXIT.refused, next)
  }
  if (!goal.agreed)
    return refuse(`${slug} is not agreed yet.`, `agree it first: wl goal check ${slug}.`)
  const { state, ended } = summaryOf(goal, attemptsAt({ root, store }, goal))
  if (state === 'ended')
    return refuse(`${slug} is over: ${ended}.`, `wl goal ${slug} says how to go on with it.`)
  return { goal: slug, run: goal.id, agreed: goal.agreed.hash, limit }
}

const runsFor = ({ root, store }: Place, goal: string) =>
  listRuns(store, { repo: root }).filter(({ goalOf }) => goalOf?.run === goal)
const attemptsAt = (place: Place, goal: GoalState) => attemptsOf(goal, runsFor(place, goal.id))

/** How much of a granted goal is used, and what keeps the next attempt from starting. */
export function goalUseOf(
  place: Place,
  { goal: slug, run, agreed, limit }: Granted,
  now: number,
): GoalUse {
  const { root, store } = place
  const runs = runsFor(place, run)
  const use = {
    ...{ goal: slug, limit },
    // An idea that was dropped before its build counts too, because its plan was paid for.
    started: runs.filter(({ goalOf }) => goalOf?.policy && Date.parse(goalOf.at) > now - WEEK)
      .length,
  }
  const goal = findGoal(store, root, slug)
  if (!goal || goal.id !== run) return { ...use, stopped: `There is no goal ${slug} any more.` }
  const attempts = attemptsOf(goal, runs)
  const standing = summaryOf(goal, attempts, now, patienceOf(root))
  const known = { ...use, standing }
  if (goal.agreed?.hash !== agreed)
    return { ...known, stopped: `It was agreed again after the grant. ${GRANT_AGAIN}` }
  if (standing.state === 'ended') return { ...known, stopped: standingText(standing) }
  const edited = editedGoal(place, goal, now)
  if (edited)
    return {
      ...known,
      stopped: `Somebody changed ${andList(edited.parts)}, and nobody agreed that. ${GRANT_AGAIN}`,
    }
  // One whose plan is still being written is not counted as tried, and it is not over either.
  const open =
    attempts.find(({ result }) => result === 'open') ??
    runs.find(({ phase, buildStartedAt }) => phase !== 'dropped' && buildStartedAt === null)
  return { ...known, ...(open ? { waiting: open.slug } : {}) }
}

/** Whether another attempt can start now. */
export const roomFor = ({ limit, started, waiting, stopped }: GoalUse) =>
  !stopped && !waiting && started < limit

/** How much of its grant a goal has used, in one line. */
export const goalUseLine = ({ goal, limit, started, waiting, stopped, standing }: GoalUse) =>
  [
    `Goal ${goal}: ${started} of ${limit} attempts started in seven days.`,
    stopped ?? (standing ? standingText(standing) : ''),
    waiting && !stopped ? `The next one waits for ${waiting}.` : '',
  ]
    .filter(Boolean)
    .join(' ')

/** Whether the person granted the goal of this run, as it is agreed now. Null when they did. */
export function goalGrantProblem(
  store: string,
  { goals }: Pick<Policy, 'goals'>,
  { goalOf, repo }: Pick<RunState, 'goalOf' | 'repo'>,
): string | null {
  const granted = goals?.find(({ run }) => run === goalOf?.run)
  if (!goalOf || !granted) return `The policy does not cover the goal ${goalOf?.slug ?? 'of it'}.`
  return findGoal(store, repo, goalOf.slug)?.agreed?.hash === granted.agreed
    ? null
    : `The goal ${goalOf.slug} was agreed again after the grant.`
}
