// Where a step stands against its output-token budget (#254, #266). Research and planning share
// the thresholds, so a session reads the same advice from wl discover check and wl plan check.

/** Past this share of the budget, a step writes up while it can still finish within it. */
export const WRITE_UP_AT = 0.8

export type Standing = 'under' | 'near' | 'over' | 'unknown'

export function standing(spent: number | null, budget: number): Standing {
  if (spent === null) return 'unknown'
  if (spent >= budget) return 'over'
  return spent >= budget * WRITE_UP_AT ? 'near' : 'under'
}

/** Output tokens written as a whole number or in thousands, such as 30k; null otherwise. */
export function outputTokens(value: string): number | null {
  const match = /^([1-9]\d*)(k?)$/i.exec(value.trim())
  return match?.[1] ? Number(match[1]) * (match[2] ? 1000 : 1) : null
}
