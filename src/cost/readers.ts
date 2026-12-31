// What each source of a research cost (#526). Its reader works in a conversation of its own, so no
// step of the person's session has it.
import type { angleCost, checkCost } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import { choiceName } from '../run/choice.js'
import { count } from '../shared/count.js'
import type { ResearchAngle } from '../state/research-angles.js'

/** The turns of every reader, which count in the cost of the research. */
export const readerTurns = (
  angles: readonly ResearchAngle[] | undefined,
): Value<typeof checkCost>[] =>
  (angles ?? []).flatMap(({ turns }) =>
    turns.map(({ client, model, seconds, tokens, insteadOf }) => ({
      client,
      model,
      seconds,
      tokens,
      ...(insteadOf ? { insteadOf } : {}),
    })),
  )

/** One row for each angle and model, because another model can take one up later. */
export function angleCosts(
  angles: readonly ResearchAngle[] | undefined,
): Value<typeof angleCost>[] {
  const rows = new Map<string, Value<typeof angleCost>>()
  for (const { angle, source, turns } of angles ?? [])
    for (const { client, model, seconds, tokens } of turns) {
      const key = JSON.stringify([angle, client, model])
      const row = rows.get(key) ?? {
        ...{ angle, source, client, model },
        ...{ turns: 0, seconds: 0, tokens: 0 },
      }
      row.turns += 1
      row.seconds += seconds
      row.tokens = row.tokens === null || tokens === null ? null : row.tokens + tokens
      rows.set(key, row)
    }
  return [...rows.values()]
}

/** What each source cost, for the report. Empty when no reader worked. */
export const angleCostLines = (
  rows: readonly Value<typeof angleCost>[],
  duration: (seconds: number) => string,
): string[] =>
  rows.length
    ? [
        'Readers of the research, in no row above:',
        ...rows.map(
          ({ angle, source, turns, seconds, tokens, ...choice }) =>
            `  ${angle}, from ${source}: ${tokens === null ? 'unknown' : count(tokens)} output tokens and ${duration(seconds)} in ${turns} ${turns === 1 ? 'turn' : 'turns'} (${choiceName(choice)})`,
        ),
      ]
    : []
