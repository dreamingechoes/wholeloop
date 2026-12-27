// Display the person's note consistently wherever the run reports manual evidence (#324).
import type { PersonCheck } from '../state/events.js'

/** What a person looked at, with their own words. */
export const personCheckLines = (checks: readonly PersonCheck[] = []) =>
  checks.map(
    ({ criterion, note, met }) =>
      `Checked by the person: ${criterion} (${met ? 'met' : 'not met'}). ${note}`,
  )

/** How many there are, for a line that has to stay short however long the work is (#593). */
export function personCheckCount(checks: readonly PersonCheck[] = []): string {
  const missed = checks.filter(({ met }) => !met).length
  return checks.length
    ? `${checks.length} checked by the person${missed ? `, ${missed} not met` : ''}`
    : ''
}
