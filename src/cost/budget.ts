// Where a step stands against its output-token budget (#254, #266). Research and planning read
// the same standings, so a session follows the same advice from wl discover check and wl plan check.

/** Past this share of the budget, research writes up: its brief is short next to its reading. */
export const WRITE_UP_AT = 0.8

/**
 * A plan writes its spec from half its budget (#277): the spec is its most expensive step, about
 * as costly as everything before it, so 80% left too little room and plans ended over budget.
 */
export const PLAN_WRITE_AT = 0.5

export type Standing = 'under' | 'near' | 'over' | 'unknown'

/** How much of a budget is gone. Without a known cost it is `unknown`, and never under it. */
export function standing(spent: number | null, budget: number, writeAt = WRITE_UP_AT): Standing {
  if (spent === null) return 'unknown'
  if (spent >= budget) return 'over'
  return spent >= budget * writeAt ? 'near' : 'under'
}

/** Output tokens written as a whole number or in thousands, such as 30k; null otherwise. */
export function outputTokens(value: string): number | null {
  const match = /^([1-9]\d*)(k?)$/i.exec(value.trim())
  return match?.[1] ? Number(match[1]) * (match[2] ? 1000 : 1) : null
}
