// The checks of a build can be the person's own settings, which no commit shows (#463). Comparing
// them with the ones the build started with keeps a check from disappearing unnoticed.
import type { Check } from '../check/config.js'

/** What changed, by name: a command can hold something the person would not publish. */
export function changedChecks(before: readonly Check[] | undefined, now: readonly Check[]) {
  if (!before) return []
  const command = (checks: readonly Check[], name: string) =>
    checks.find((check) => check.name === name)?.command
  return [
    ...before
      .filter(({ name }) => command(now, name) === undefined)
      .map(({ name }) => `${name} no longer runs`),
    ...now.flatMap(({ name, command: current }) => {
      const earlier = command(before, name)
      if (earlier === current) return []
      return [earlier === undefined ? `${name} was added` : `${name} runs another command`]
    }),
  ]
}

/** How that is told. It is no reason to stop, because the person can have changed them. */
export const checksChangedLine = (changes: readonly string[]) =>
  `The checks changed after the build started: ${changes.join(', ')}.`
