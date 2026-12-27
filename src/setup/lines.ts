// How a step in a worktree of its own reads, for the trial of a setup and for a branch (#592).
import type { Trial } from './trial.js'

/** One step with its time. A step that could not run is not one that failed. */
export const stepLines = (name: string, step: NonNullable<Trial['setup']>) => [
  `${step.passed ? '✓' : step.couldNotRun ? '?' : '✗'} ${name}  ${step.command}  ${step.seconds}s${step.location ? `  in ${step.location}` : ''}`,
  ...(step.couldNotRun
    ? [`    could not run: ${step.couldNotRun}`]
    : (step.output ?? []).map((line) => `    ${line}`)),
]
