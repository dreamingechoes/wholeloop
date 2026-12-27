// The policy counts the whole run, including turns that never delivered a step. A limit of the run is
// for the person to raise, and the end of a day's allowance only asks to wait (#568).
import { budgetProblem, type Policy, type usageFor } from '../policy/policy.js'
import { nextUtcDay } from '../shared/clock.js'
import type { RunState } from '../state/run-state.js'

type Turn = NonNullable<RunState['headless']>['turns'][number]
function cost(turns: Turn[]) {
  const tokens = turns.some((turn) => turn.tokens === null)
    ? 'unknown'
    : turns.reduce((sum, turn) => sum + (turn.tokens ?? 0), 0)
  const seconds = turns.reduce((sum, turn) => sum + turn.seconds, 0)
  return `${turns.length} turn(s), ${tokens} output tokens, ${seconds}s`
}

type Usage = ReturnType<typeof usageFor>
type Share = { tokens: number; seconds: number }
/** A policy whose run limits are only the part of the day that this run was given. */
export type SharedPolicy = Policy & { granted?: Pick<Policy, 'tokens' | 'seconds'> }

/**
 * The policy with the part of its limits that one task can use. The limits of the person stay in
 * `granted`, to tell which one was reached.
 */
export const withShare = (policy: Policy, share: Share): SharedPolicy => ({
  ...policy,
  tokens: { ...policy.tokens, run: Math.min(policy.tokens.run, share.tokens) },
  seconds: { ...policy.seconds, run: Math.min(policy.seconds.run, share.seconds) },
  granted: { tokens: policy.tokens, seconds: policy.seconds },
})

const NOTHING = { runs: 0, tokens: 0, seconds: 0 }

/** When a run that may start nothing more can go on by itself. Null when its own limit ended it. */
export function resumesAt(policy: SharedPolicy, usage: Usage, now: number): string | null {
  const own = { ...policy, ...policy.granted }
  if (budgetProblem(own, { ...usage, day: NOTHING }, false)) return null
  const spent = budgetProblem(own, { ...usage, current: NOTHING }, false)
  return new Date(spent ? nextUtcDay(now) : now).toISOString()
}

/** Why nothing more can start, in the words of what really ended. */
export function limitProblem(policy: SharedPolicy, usage: Usage, now: number) {
  const problem = budgetProblem(policy, usage, false)
  if (!problem) return null
  // In the limits that the person granted, because nobody chose the number of a part.
  const spent = budgetProblem({ ...policy, ...policy.granted }, usage, false)
  const resumes = resumesAt(policy, usage, now)
  if (!resumes) return { problem: spent ?? problem }
  return {
    problem: `${spent ?? "The run used the part of the day's allowance that it was given."} The limit of the run itself was not reached.`,
    resumes,
  }
}

/** When a run goes on by itself, and what to do without a watch. */
export const resumeText = (slug: string, resumes: string) =>
  `It goes on from ${resumes} by itself under a factory watch. Without one, run wl run ${slug} from then.`

/** The message for a limit that was reached, with what each step used. */
export function limitDetails(
  run: RunState,
  usage: Usage,
  problem: string,
  resumes?: string | undefined,
) {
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
    next: resumes
      ? resumeText(run.slug, resumes)
      : `Raise the limit from your terminal with wl policy grant, then resume.${run.commit ? ` Or open the committed build from your terminal with wl pr ${run.slug}.` : ''}`,
  }
}
