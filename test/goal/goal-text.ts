// A goal document with any of its parts changed, for the tests that read or agree one.

export interface GoalParts {
  goal?: string
  measure?: string
  read?: string
  gain?: string
  guardrails?: string
  attempts?: string
  until?: string
}

export const goalText = ({
  goal = 'The home page weighs less than 200 KB, because half of the visits come from a phone.',
  measure = '- [ ] The home page is light — checked by metric "page-weight" at most 200',
  read = 'Read: on each commit',
  gain = 'Smallest gain: 5',
  guardrails = '- [ ] Nothing breaks — checked by metric "page-errors" at most 0',
  attempts = 'Attempts: 5',
  // Some of the tests that agree this goal run with the real clock, so this day never arrives (#670).
  until = 'Until: 2099-12-31',
}: GoalParts = {}): string => `## Goal
${goal}

## Measure
${measure}
${read}
${gain}

## Guardrails
${guardrails}

## Limits
${attempts}
${until}
`
