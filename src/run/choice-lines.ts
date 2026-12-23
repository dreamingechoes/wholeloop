// How wl config show and wl doctor tell which client and model each step of a headless run would use.
import type { checkSource, reviewSource, stepSource } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { LEVELS } from '../plan/difficulty.js'
import {
  type AllResolved,
  choiceName,
  MODEL_STEPS,
  type ModelStep,
  type Resolved,
} from './choice.js'

export const stepSources = (resolved: AllResolved): Value<typeof stepSource>[] =>
  MODEL_STEPS.flatMap((step) => {
    const { levels } = resolved
    if (step !== 'build' || !levels) return [{ step, ...resolved[step] }]
    return LEVELS.map((level) => ({
      step,
      level,
      ...(level === 'normal' ? resolved.build : levels[level]),
    }))
  })

export const stepSourceName = ({ step, level }: Value<typeof stepSource>) =>
  `${step}${level ? `, ${level} tasks` : ''}`

export const stepSourceLine = (source: Value<typeof stepSource>) =>
  `${choiceName(source)} (${[...new Set([source.clientFrom, source.modelFrom].filter(Boolean))].join('; ')})`

/** What the review would use, or nothing while run-review is off. */
export function reviewSourceOf(
  resolved: Record<ModelStep | 'run', Resolved>,
  on: boolean,
): Value<typeof reviewSource> | null {
  const { build, review } = resolved
  return on
    ? { ...review, sameAsBuild: build.client === review.client && build.model === review.model }
    : null
}

export const reviewSourceLine = (source: Value<typeof reviewSource>) =>
  `${stepSourceLine({ step: 'build', ...source })}${source.sameAsBuild ? ', the same model that builds' : ''}`

/** The check of a brief uses the reviewer, and shows nothing while verify-research is off. */
export const checkSourceOf = (
  { review }: Record<ModelStep | 'run', Resolved>,
  on: boolean,
): Value<typeof checkSource> | null => (on ? { ...review } : null)

export const checkSourceLine = (source: Value<typeof checkSource>) =>
  stepSourceLine({ step: 'plan', ...source })
