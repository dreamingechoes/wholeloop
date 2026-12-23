// What each client and model spent, from the recorded headless turns. Both reports and wl cost use
// it, so they never disagree about which model did what.
import type { headlessTurn, modelCost } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { choiceName } from '../run/choice.js'
import { count } from '../shared/count.js'

type Turn = Value<typeof headlessTurn>
type ModelCost = Value<typeof modelCost>

/** Only turns that used a model. An unmeasured turn leaves its model's tokens unknown. */
export function modelCosts(turns: readonly Turn[]): ModelCost[] {
  const costs = new Map<string, ModelCost>()
  for (const { client, model = null, step, tokens, seconds, review } of turns) {
    if (!client) continue
    const key = JSON.stringify([client, model, Boolean(review)])
    const cost = costs.get(key) ?? {
      client,
      model,
      steps: [],
      ...(review ? { review: true as const } : {}),
      turns: 0,
      tokens: 0,
      seconds: 0,
    }
    if (!cost.steps.includes(step)) cost.steps.push(step)
    cost.turns += 1
    cost.tokens = cost.tokens === null || tokens === null ? null : cost.tokens + tokens
    cost.seconds += seconds
    costs.set(key, cost)
  }
  return [...costs.values()]
}

/** Printed reports read back from JSON are read-only, so this accepts them too. */
export const modelLine = (
  costs: readonly (Omit<ModelCost, 'steps'> & { readonly steps: readonly string[] })[],
) =>
  `Models: ${costs
    .map(
      (cost) =>
        `${choiceName(cost)} (${cost.review ? 'review' : cost.steps.join(', ')}) ${cost.tokens === null ? 'unknown' : count(cost.tokens)} output tokens in ${cost.turns} ${cost.turns === 1 ? 'turn' : 'turns'}`,
    )
    .join('; ')}.`
