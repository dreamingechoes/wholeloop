// What the checks that a builder does not see add to a change (#684), from the changes that had them. A
// person reads it before they ask for them in a policy.
import type { ReserveChoices } from '../run/clients.js'
import type { RunState } from '../state/run-state.js'
import { alike, ENOUGH, rangeText, usual } from './forecast.js'

type Turn = NonNullable<RunState['headless']>['turns'][number]

/**
 * What the reserved checks usually take with these models, or how many changes are missing before
 * it can say it.
 */
export function reservingOutlook(
  runs: readonly RunState[],
  { writer, reader }: ReserveChoices,
  repo: string,
): string {
  const samples = runs.flatMap((run) => {
    const turns = run.headless?.turns.filter(({ reserves }) => reserves) ?? []
    // With other models, the cost says nothing about these.
    const same = ({ client, model = null, reserves }: Turn) => {
      const choice = reserves === 'rules' ? writer : reader
      return client === choice.client && model === choice.model
    }
    if (!run.reservedWritten || !turns.length || !turns.every(same)) return []
    let tokens = 0
    for (const turn of turns) {
      if (turn.tokens === null || turn.allowance) return []
      tokens += turn.tokens
    }
    const seconds = turns.reduce((sum, turn) => sum + turn.seconds, 0)
    return [{ repo: run.repo, at: run.reservedWritten.at, tokens, seconds }]
  })
  const { items } = alike(samples, repo)
  const many = `${items.length || 'no'} ${items.length === 1 ? 'change' : 'changes'} with these models`
  return items.length < ENOUGH
    ? `Usually: not enough to compare yet (${many}, and it takes ${ENOUGH})`
    : `Usually: ${rangeText({
        seconds: usual(items.map(({ seconds }) => seconds)),
        tokens: usual(items.map(({ tokens }) => tokens)),
      })} (${many})`
}
