// What wl cost prints.

import { forecastResult } from '../forecast.js'
import { difficultyRow, modelCost, movedUp } from '../headless.js'
import { policyTokens } from '../policy.js'
import { angleCost } from '../research.js'
import { angleRow } from '../review.js'
import {
  array,
  literal,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  union,
} from '../schema.js'
import { clientSession, strings } from '../shared.js'
import { run } from './common.js'

const tokens = object({ output: number, input: number, cacheWrite: number, cacheRead: number })

const cost = {
  tokens: nullable(tokens),
  seconds: number,
  activeSeconds: nullable(number),
  messages: nullable(number),
  toolCalls: nullable(number),
  subagents: optional(object({ threads: number, tokens })),
}

const costTotal = object(cost)

const costReport = object({
  ...run,
  steps: array(
    object({
      ...cost,
      step: string,
      number: optional(number),
      from: string,
      to: string,
      source: oneOf('none', 'recorded', 'found'),
      sessions: array(clientSession),
      sharedTurn: optional(literal(true)),
      /** The models that answered, without those of subagents. */
      models: optional(strings),
      /** The guides that the step read (#583). */
      guides: optional(strings),
      reason: nullable(string),
    }),
  ),
  total: costTotal,
  /** What each step was expected to cost before it started, and what it cost. */
  forecasts: optional(array(forecastResult)),
  /** The build went on with the model of a more difficult level. */
  movedUp: optional(movedUp),
  /** What each client and model spent in the headless turns. */
  models: optional(array(modelCost)),
  /** What each source of a research cost, when each one had its own reader. */
  angles: optional(array(angleCost)),
  dropped: optional(object({ reason: string })),
  between: object({ turns: number, outputTokens: number }),
})

export const costOutputs = {
  'wholeloop/cost@1': union(
    costReport,
    object({
      runs: array(costReport),
      total: costTotal,
      models: optional(array(modelCost)),
      /** How the limit of tokens of the policy is held, when this project has one. */
      tokens: optional(policyTokens),
    }),
  ),
  'wholeloop/cost-difficulty@1': object({
    builds: array(difficultyRow),
    /** Builds with fewer than this say too little about their model. */
    enough: number,
    /** Builds made in a session, for which no model is recorded. */
    inSessions: number,
  }),
  'wholeloop/cost-angles@1': object({
    angles: array(angleRow),
    /** With fewer reviews than this, a row says too little about its model. */
    enough: number,
  }),
}
