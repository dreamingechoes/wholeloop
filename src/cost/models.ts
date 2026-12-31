// What each client and model spent, from the recorded headless turns. Both reports and wl cost use
// it, so they never disagree about which model did what.
import type { headlessTurn, modelCost } from '../contracts/headless.js'
import type { checkCost, reservedCost } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import { qaRole } from '../review/qa-report.js'
import { choiceName } from '../run/choice.js'
import { count } from '../shared/count.js'

type Turn = Value<typeof headlessTurn>
type ModelCost = Value<typeof modelCost>

/** Only turns that used a model. An unmeasured turn leaves its model's tokens unknown. */
export function modelCosts(
  turns: readonly Turn[],
  /** Checks of briefs, which the person asks for outside any headless run. */
  checks: readonly Value<typeof checkCost>[] = [],
  /** Readers of a research, which the session of the person starts. */
  readers: readonly Value<typeof reservedCost>[] = [],
  /** The cases against a decision, which the person or their session asks for. */
  cases: readonly Value<typeof checkCost>[] = [],
  /** The turns that wrote reserved checks for a person. */
  reserving: readonly Value<typeof reservedCost>[] = [],
): ModelCost[] {
  const costs = new Map<string, ModelCost>()
  for (const {
    client,
    model = null,
    step,
    tokens,
    seconds,
    review,
    reserves,
    angle,
    refutes,
    insteadOf,
  } of turns) {
    if (!client || reserves) continue
    // The review of a plan and the one of its build are apart, as their steps are.
    const key = JSON.stringify([client, model, review ? step : null])
    const cost = costs.get(key) ?? {
      client,
      model,
      steps: [],
      ...(review ? { review: true as const } : {}),
      turns: 0,
      tokens: 0,
      seconds: 0,
    }
    if (review && angle) {
      const role = review.startsWith('qa-')
        ? qaRole(angle)
        : refutes
          ? `second look at ${angle}`
          : angle
      cost.readings ??= []
      const label = insteadOf ? `${role} instead of ${choiceName(insteadOf)}` : role
      if (!cost.readings.includes(label)) cost.readings.push(label)
    }
    if (!cost.steps.includes(step)) cost.steps.push(step)
    cost.turns += 1
    cost.tokens = cost.tokens === null || tokens === null ? null : cost.tokens + tokens
    cost.seconds += seconds
    costs.set(key, cost)
  }
  for (const [name, spent] of [
    ['check', checks] as const,
    ['reader', readers] as const,
    ['against', cases] as const,
    [
      'reserved',
      [
        // A step of their own (#684), whoever asked for them.
        ...turns.flatMap(({ client, model = null, tokens, seconds, reserves, insteadOf }) =>
          client && reserves ? [{ client, model, tokens, seconds, insteadOf }] : [],
        ),
        ...reserving,
      ],
    ] as const,
  ])
    for (const turn of spent) {
      const { client, model, tokens, seconds } = turn
      const key = JSON.stringify([client, model, name])
      const cost = costs.get(key)
      const readings = cost?.readings ?? []
      if ('insteadOf' in turn && turn.insteadOf) {
        const label = `instead of ${choiceName(turn.insteadOf)}`
        if (!readings.includes(label)) readings.push(label)
      }
      costs.set(key, {
        client,
        model,
        steps: [],
        [name]: true as const,
        ...(readings.length ? { readings } : {}),
        turns: (cost?.turns ?? 0) + 1,
        tokens: cost?.tokens === null || tokens === null ? null : (cost?.tokens ?? 0) + tokens,
        seconds: (cost?.seconds ?? 0) + seconds,
      })
    }
  // Readers finish in parallel. Their order belongs to the trace, while the
  // same set of jobs must give the same cost breakdown whichever ends first.
  for (const cost of costs.values()) cost.readings?.sort()
  return [...costs.values()]
}

type DisplayCost = Omit<ModelCost, 'steps' | 'readings'> & {
  readonly steps: readonly string[]
  readonly readings?: readonly string[]
}

function reviewLabel(cost: DisplayCost) {
  const phase = cost.steps.includes('plan') ? 'review of the plan' : 'review'
  if (!cost.readings?.length) return phase
  return cost.readings.every((part) => part.startsWith('QA '))
    ? cost.readings.join(', ')
    : `${phase}: ${cost.readings.join(', ')}`
}

function costRole(cost: DisplayCost) {
  if (cost.review) return reviewLabel(cost)
  const role = cost.check
    ? 'check of the brief'
    : cost.reader
      ? 'readers of a research'
      : cost.against
        ? 'case against a decision'
        : cost.reserved
          ? 'reserved checks'
          : cost.steps.join(', ')
  return cost.readings?.length ? `${role}: ${cost.readings.join(', ')}` : role
}

/** Printed reports read back from JSON are read-only, so this accepts them too. */
export const modelLine = (costs: readonly DisplayCost[]) =>
  `Models: ${costs
    .map(
      (cost) =>
        `${choiceName(cost)} (${costRole(cost)}) ${cost.tokens === null ? 'unknown' : count(cost.tokens)} output tokens in ${cost.turns} ${cost.turns === 1 ? 'turn' : 'turns'}`,
    )
    .join('; ')}.`
