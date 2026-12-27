// When a build goes on with the model of the next level (#489). It reads only what is recorded, so a
// controller that takes over from a dead one reaches the same decision, and never a second time.
import { readConfig } from '../check/config.js'
import type { headlessMove } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import type { Level } from '../plan/difficulty.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { readUserConfig } from '../state/store.js'
import { buildChoice, type Choices, choiceName, escalates, levelAbove } from './choice.js'

export type Move = Value<typeof headlessMove>

/** One failure is normal work. A second one says that the first told the model too little. */
const FAILURES = 2

/** Whether the settings let a build that fails go to a stronger model. */
export const escalationOn = (root: string, store: string) =>
  escalates(readConfig(root), readUserConfig(store))

/** The level that builds now: the approved one, or the one the build has moved to. */
export const buildLevel = (run: Pick<RunState, 'difficulty' | 'headless'>): Level =>
  run.headless?.movedUp?.to ?? run.difficulty?.level ?? 'normal'

/**
 * The attempts that failed in headless build turns since the build began or was reopened. An attempt
 * made in a person's session says nothing about the model of a headless run.
 */
function failedAttempts(events: readonly RunEvent[]): number {
  let building = false
  let failed: (readonly string[])[] = []
  for (const event of events) {
    if (event.type === 'headless.turn-started') building = event.step === 'build' && !event.review
    else if (event.type === 'headless.turn' || event.type === 'headless.started') building = false
    else if (event.type === 'build.reopened') failed = []
    else if (event.type === 'check.recorded' && building && !event.passed)
      failed.push(event.reserved?.failed ?? [])
    // A reserved rule that was wrong says nothing about the model either (#683).
    else if (event.type === 'plan.approved' && event.reserved?.corrected) {
      const { corrected } = event.reserved
      failed = failed.filter(
        (rules) => !rules.length || !rules.every((rule) => corrected.includes(rule)),
      )
    }
  }
  return failed.length
}

/** Where a build has to go on now, or null while it stays with the model it has. */
export function moveUp(
  run: RunState,
  events: readonly RunEvent[],
  steps: Choices['steps'],
  on: boolean,
): Move | null {
  // A blocked build has no attempts left for another model, and moving up never adds one.
  if (!on || run.headless?.movedUp || run.phase !== 'building' || run.lastCheck?.passed !== false)
    return null
  const attempts = failedAttempts(events)
  const from = buildLevel(run)
  const above = levelAbove(steps, from)
  if (attempts < FAILURES || !above) return null
  return {
    from,
    to: above.level,
    before: buildChoice(steps, from),
    after: above.choice,
    attempts,
  }
}

/** Whether the build in progress is still the one that moved up, and not a later follow-up. */
export function movedInThisBuild(events: readonly RunEvent[]): boolean {
  const types = events.map(({ type }) => type)
  return types.lastIndexOf('headless.moved-up') > types.lastIndexOf('build.reopened')
}

/** The models by name, with their clients only where the names alone would not tell them apart. */
export function movedLine({ before, after, attempts }: Move): string {
  const plain = before.model && after.model && before.model !== after.model
  const [first, second] = plain
    ? [before.model, after.model]
    : [choiceName(before), choiceName(after)]
  return `Built by ${first}, then by ${second} after ${attempts} attempts.`
}
