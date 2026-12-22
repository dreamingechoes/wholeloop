// How wl config show and wl doctor tell which client and model each step of a headless run would use.
import type { stepSource } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { choiceName, MODEL_STEPS, type ModelStep, type Resolved } from './choice.js'

export const stepSources = (
  resolved: Record<ModelStep | 'run', Resolved>,
): Value<typeof stepSource>[] => MODEL_STEPS.map((step) => ({ step, ...resolved[step] }))

export const stepSourceLine = (source: Value<typeof stepSource>) =>
  `${choiceName(source)} (${[...new Set([source.clientFrom, source.modelFrom].filter(Boolean))].join('; ')})`
