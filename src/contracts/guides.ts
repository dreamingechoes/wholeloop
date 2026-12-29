// The guides that a step can read, and which one it read (#583).
import { array, literal, nullable, object, oneOf, optional, string } from './schema.js'
import { strings } from './shared.js'

export const guideStep = oneOf('plan', 'build', 'frame', 'discover')
export const guideSource = oneOf('built-in', 'repository', 'user')

export const givenGuide = {
  step: guideStep,
  name: string,
  source: guideSource,
  /** The hash of the whole text, so that two versions of a guide are told apart. */
  hash: string,
  file: optional(string),
  /** Who was going to read it. Absent when the client did not say which model answers. */
  client: optional(string),
  model: optional(string),
}

/** What the start of a step says about its guide. */
export const startGuide = object({
  path: string,
  name: string,
  source: guideSource,
  hash: string,
  file: optional(string),
  /** Rules that name a model could not be tried. */
  unknownModel: optional(literal(true)),
})

export const guideList = object({
  guides: array(
    object({
      name: string,
      source: guideSource,
      steps: array(guideStep),
      /** It also has a page for the model that writes reserved checks, which is no step (#684). */
      reserve: optional(literal(true)),
      /** QA reads a guide outside any build or plan event. */
      qa: optional(literal(true)),
      folder: optional(string),
      extends: optional(strings),
      about: optional(string),
    }),
  ),
  rules: array(object({ pattern: string, guide: string, from: string })),
  problems: strings,
  /** The text of one step, when a guide and a step are named. */
  text: optional(nullable(string)),
})
