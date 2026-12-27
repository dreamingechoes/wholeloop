// What the factory may start for the granted goals in one pass, and what it tells the person when a goal
// is over (#606). The number is read here, so an attempt starts only while the goal still needs one.

import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { taskSlug } from '../plan/naming.js'
import { startPlan } from '../plan/start.js'
import type { Policy } from '../policy/policy.js'
import { underGrant } from '../policy/variables.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { oneLine } from '../shared/text.js'
import { findGoal } from '../state/goals.js'
import { findRun, listRuns } from '../state/runs.js'
import { specPath } from '../workspace/paths.js'
import { type GoalUse, goalUseOf, type Place, roomFor } from './grant.js'
import { refreshGoal } from './refresh.js'
import { unread } from './standing.js'

/** A goal that the factory leaves, with one key for each cause. */
export interface GoalStop {
  goal: string
  key: string
  text: string
}
interface GoalWork {
  goal: string
  attempt: number
  title: string
}

const attemptNumber = ({ root, store }: Place, goal: string) =>
  listRuns(store, { repo: root }).filter(({ goalOf }) => goalOf?.slug === goal).length + 1

/**
 * The goals that can have an attempt now, and the ones that stopped with their reason. A number
 * that cannot be read starts nothing.
 */
export async function goalWork(
  place: Place,
  { goals = [], variables }: Pick<Policy, 'goals' | 'variables'>,
  own: Io,
  now: number,
  notes: string[],
): Promise<{ free: GoalWork[]; stops: GoalStop[] }> {
  const { root, store } = place
  // The command of a goal runs the code that the attempts changed.
  const io = underGrant(own, { variables })
  const free: GoalWork[] = []
  const stops: GoalStop[] = []
  const stop = (goal: string, key: string, text: string) => {
    stops.push({ goal, key: `${goal} ${key}`, text })
    notes.push(`Goal ${goal}: ${text}`)
  }
  for (const granted of goals) {
    const { goal: slug } = granted
    try {
      let use = goalUseOf(place, granted, now)
      let goal = findGoal(store, root, slug)
      let problem: string | undefined
      // Its last attempt can end it, and that is recorded once like any other end.
      const ending = use.standing?.ended && !goal?.ended
      if (goal && !use.waiting && (!use.stopped || ending)) {
        const read = await refreshGoal(place, goal, io, { often: false })
        use = goalUseOf(place, granted, now)
        goal = read.history.goal
        const last = goal.readings.at(-1)
        const missing = last && unread(last)
        problem =
          read.problem ??
          (missing ? `${missing.metric}: ${missing.detail ?? 'it gave no value to compare'}` : '')
      }
      if (use.stopped) stop(slug, causeKey(use, goal?.ended?.at ?? goal?.agreed?.at), use.stopped)
      else if (problem)
        stop(
          slug,
          `unread ${goal?.agreed?.at}`,
          `Its number could not be read, so nothing starts for it. ${oneLine(problem, 300)}`,
        )
      else if (roomFor(use))
        free.push({
          goal: slug,
          attempt: attemptNumber(place, slug),
          title: oneLine(use.standing?.goal ?? slug, 200),
        })
    } catch (error) {
      // One goal must not keep the queue and the others from their work.
      notes.push(
        `Goal ${slug}: ${error instanceof CliError ? error.message : 'It could not be read.'}`,
      )
    }
  }
  return { free, stops }
}

const causeKey = ({ standing }: GoalUse, at: string | undefined) =>
  `${standing?.ended ?? 'changed'} ${at ?? ''}`.trim()

/** Starts one attempt as the plan that a person would start. Its text is the goal that they agreed. */
export async function startGoalAttempt(
  place: Place,
  slug: string,
  io: Io,
  { policy, now }: { policy: Policy; now: number },
): Promise<string> {
  const { root, store } = place
  const granted = policy.goals?.find(({ goal }) => goal === slug)
  const use = granted && goalUseOf(place, granted, now)
  if (!use || !roomFor(use))
    throw new CliError(
      `The policy leaves no room for another attempt at ${slug}.`,
      EXIT.refused,
      'look at the grant with wl policy show.',
    )
  const attempt = attemptNumber(place, slug)
  const name = taskSlug(
    `${slug} ${attempt}`,
    `${slug}/${attempt}`,
    (known) => Boolean(findRun(store, root, known)) || existsSync(dirname(specPath(root, known))),
  )
  // Nobody knows yet what the attempt will do, so its plan can still choose another granted kind.
  const kind = policy.kinds.find((known) => known === 'feat') ?? policy.kinds[0] ?? 'feat'
  await startPlan(
    [
      ...['--type', kind, '--for', slug, '--', name],
      `Attempt ${attempt} at the goal ${slug}: ${oneLine(use.standing?.goal ?? slug, 200)}`,
    ],
    io,
    {
      goalPolicy: policy.id,
      ...(policy.integration ? { integrationBase: policy.integration } : {}),
    },
  )
  return name
}
