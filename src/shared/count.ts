// Token and entry counts as people read them, shared by cost, status and doctor so that a budget
// reads the same everywhere (#254).

/**
 * A number as people read it: 950, 1.2k or 3.4M. It loses digits, so nothing is compared with it.
 */
export function count(value: number): string {
  if (value < 1000) return String(value)
  if (value < 1_000_000) return `${(value / 1000).toFixed(1)}k`
  return `${(value / 1_000_000).toFixed(1)}M`
}
