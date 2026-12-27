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
import type { AnglePlan } from './clients.js'

/**
 * The client and the model of each step, with one line for each level when the build has different
 * ones.
 */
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

/** The step, with its level when it is only for some tasks. */
export const stepSourceName = ({ step, level }: Value<typeof stepSource>) =>
  `${step}${level ? `, ${level} tasks` : ''}`

/** The choice and the setting that it comes from, so that the person knows what to change. */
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

/**
 * What the review would use and who chose it, and whether the model that builds would review its
 * own work.
 */
export const reviewSourceLine = (source: Value<typeof reviewSource>) =>
  `${stepSourceLine({ step: 'build', ...source })}${source.sameAsBuild ? ', the same model that builds' : ''}`

/** What each angle of a review would use, once anything asks for one. */
export const angleSources = ({ angles, refuter }: AnglePlan) => ({
  angles: angles.map(({ angle, choice }) => ({ angle: angle.name, ...choice })),
  refuter: { ...refuter },
})

/**
 * What each angle of a review would use and who chose it, in one line when all of them use the
 * same.
 */
export function angleSourceLines({ angles, refuter }: ReturnType<typeof angleSources>): string[] {
  const line = (source: Value<typeof checkSource>) => stepSourceLine({ step: 'build', ...source })
  if (new Set([...angles, refuter].map(line)).size === 1)
    return [
      `Review from several angles: ${line(refuter)}, for ${angles.map(({ angle }) => angle).join(', ')} and the second look.`,
    ]
  return [
    ...angles.map((source) => `Review, ${source.angle}: ${line(source)}.`),
    `Review, second look: ${line(refuter)}.`,
  ]
}

/** The check of a brief uses the reviewer, and shows nothing while verify-research is off. */
export const checkSourceOf = (
  { review }: Record<ModelStep | 'run', Resolved>,
  on: boolean,
): Value<typeof checkSource> | null => (on ? { ...review } : null)

/** What the checker of a brief would use and who chose it. */
export const checkSourceLine = (source: Value<typeof checkSource>) =>
  stepSourceLine({ step: 'plan', ...source })
