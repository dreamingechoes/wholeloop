// Display the person's note consistently wherever the run reports manual evidence (#324).
import type { PersonCheck } from '../state/events.js'

export const personCheckLines = (checks: readonly PersonCheck[] = []) =>
  checks.map(
    ({ criterion, note, met }) =>
      `Checked by the person: ${criterion} (${met ? 'met' : 'not met'}). ${note}`,
  )
