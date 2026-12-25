// The rows that a person reads: the parts of a step that was left and taken up again, added up.
import type { TokenUsage } from '../install/adapter.js'
import type { StepCost } from './command.js'
import { addTokens, noTokens, type Subagents } from './steps.js'

const sum = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + b)
const joined = <T>(a: T | null | undefined, b: T | null | undefined, add: (a: T, b: T) => T) =>
  a && b ? add(a, b) : (a ?? b ?? null)
const addedTokens = (a: TokenUsage, b: TokenUsage) => {
  const tokens = noTokens()
  for (const part of [a, b]) addTokens(tokens, part)
  return tokens
}
const addedSubagents = (a: Subagents, b: Subagents): Subagents => ({
  threads: new Set([...a.threads, ...b.threads]),
  tokens: addedTokens(a.tokens, b.tokens),
})

/**
 * One row for each step that the person knows. A rollout and its checkpoints alternate for days, and
 * the parts of any other step are one after the other. The parts stay apart until here, because a
 * policy counts the run only when every one of them could be read.
 */
export function costRows(costs: readonly StepCost[]): StepCost[] {
  const rows: StepCost[] = []
  for (const cost of costs) {
    const same = (row: StepCost) => row.step === cost.step && row.number === cost.number
    const alternates = cost.step === 'rollout' || cost.step === 'learn'
    const index = alternates ? rows.findIndex(same) : rows.length - 1
    const row = rows[index]
    if (!row || !same(row)) {
      rows.push(cost)
      continue
    }
    const known = new Set(row.sessions.map(({ client, id }) => `${client} ${id}`))
    const models = [...new Set([...(row.models ?? []), ...(cost.models ?? [])])]
    const guides = [...new Set([...(row.guides ?? []), ...(cost.guides ?? [])])]
    const subagents = joined(row.subagents, cost.subagents, addedSubagents)
    rows[index] = {
      ...row,
      to: cost.to,
      source: [row.source, cost.source].includes('recorded')
        ? 'recorded'
        : row.source === 'none'
          ? cost.source
          : row.source,
      sessions: [
        ...row.sessions,
        ...cost.sessions.filter(({ client, id }) => !known.has(`${client} ${id}`)),
      ],
      seconds: row.seconds + cost.seconds,
      activeSeconds: sum(row.activeSeconds, cost.activeSeconds),
      ...(row.sharedTurn || cost.sharedTurn ? { sharedTurn: true as const } : {}),
      messages: sum(row.messages, cost.messages),
      toolCalls: sum(row.toolCalls, cost.toolCalls),
      tokens: joined(row.tokens, cost.tokens, addedTokens),
      ...(models.length ? { models } : {}),
      ...(guides.length ? { guides } : {}),
      ...(subagents ? { subagents } : {}),
      reason: row.reason ?? cost.reason,
    }
  }
  return rows
}
