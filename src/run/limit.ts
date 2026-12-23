// The policy counts the whole run, including turns that never delivered a step.
import type { usageFor } from '../policy/policy.js'
import type { RunState } from '../state/project.js'

type Turn = NonNullable<RunState['headless']>['turns'][number]
function cost(turns: Turn[]) {
  const tokens = turns.some((turn) => turn.tokens === null)
    ? 'unknown'
    : turns.reduce((sum, turn) => sum + (turn.tokens ?? 0), 0)
  const seconds = turns.reduce((sum, turn) => sum + turn.seconds, 0)
  return `${turns.length} turn(s), ${tokens} output tokens, ${seconds}s`
}

export function limitDetails(run: RunState, usage: ReturnType<typeof usageFor>, problem: string) {
  const turns = run.headless?.turns ?? []
  return {
    message: [
      problem,
      `Policy usage: run ${usage.current.tokens ?? 'unknown'} output tokens, ${usage.current.seconds}s; day ${usage.day.tokens ?? 'unknown'} output tokens, ${usage.day.seconds}s.`,
      'Recorded turns:',
      ...(['plan', 'build', 'pull request'] as const).map((step) => {
        const selected = turns.filter((turn) => turn.step === step && !turn.review)
        return `- ${step}: ${cost(selected)}; refused: ${cost(selected.filter((turn) => turn.refused))}.`
      }),
      ...(turns.some(({ review }) => review)
        ? [`- review: ${cost(turns.filter(({ review }) => review))}.`]
        : []),
    ].join('\n'),
    next: `Raise the limit from your terminal with wl policy grant, then resume.${run.commit ? ` Or open the committed build from your terminal with wl pr ${run.slug}.` : ''}`,
  }
}
