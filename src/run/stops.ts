// Why a run stops, in the shape that its record, its report and the person read.
import type { headlessStop } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { hostProblem } from '../hosts/answer.js'
import type { usageFor } from '../policy/policy.js'
import type { CliError } from '../shared/errors.js'
import type { RunState } from '../state/run-state.js'
import type { HeadlessStep } from './guard.js'
import { limitDetails, limitProblem, resumeText, type SharedPolicy } from './limit.js'
import type { ProjectProblem } from './project-problem.js'

export type Stop = Value<typeof headlessStop>

/**
 * A stop with its cause and what to do. `reason` decides whether the factory tries again by itself,
 * so do not choose it by its words.
 */
export function stop(
  reason: Stop['reason'],
  message: string,
  next: string,
  step?: HeadlessStep,
): Stop {
  return { reason, message, next, ...(step ? { step } : {}) }
}

/** Why a run may start nothing more, when its limits or those of the day say so. */
export function spentStop(
  run: RunState,
  policy: SharedPolicy,
  usage: ReturnType<typeof usageFor>,
  now: number,
): Stop | null {
  const limited = limitProblem(policy, usage, now)
  if (!limited) return null
  const { problem, resumes } = limited
  const { message, next } =
    resumes || /(?:output token|time) limit/.test(problem)
      ? limitDetails(run, usage, problem, resumes)
      : { message: problem, next: 'Review wl policy show and the run cost.' }
  return { ...stop('limit', message, next), ...(resumes ? { resumes } : {}) }
}

/** A stop between two steps, because another wl has to take the next one. Nobody is needed for it. */
export function updateStop(slug: string, updated: string, now: number): Stop {
  const resumes = new Date(now).toISOString()
  return { ...stop('limit', updated, resumeText(slug, resumes)), resumes, updated: true }
}

/** The problem of the project as a field, or nothing. */
export const projectOf = (project: ProjectProblem | undefined) => (project ? { project } : {})

/** Which checks could not run, and why. */
export const unableText = (checks: NonNullable<RunState['unable']>) =>
  checks.map(({ name, reason }) => `${name}, because ${reason}`).join('; ')

/**
 * A stop because the code host refused, marked as a problem of the project when any other task
 * would meet it too.
 */
export const hostStop = ({ message, next }: CliError): Stop => ({
  ...stop('refused', message, next, 'pull request'),
  ...projectOf(hostProblem(message)),
})

/** A stop that waits for words. Without `next`, it asks for an answer. */
export function needsPerson(slug: string, step: HeadlessStep, message: string, next?: string) {
  return stop('person', message, next ?? `wl run ${slug} --reply "<answer>"`, step)
}
