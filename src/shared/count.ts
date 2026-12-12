// Token and entry counts as people read them, shared by cost, status and doctor so that a budget
// reads the same everywhere (#254).
export function count(value: number): string {
  if (value < 1000) return String(value)
  if (value < 1_000_000) return `${(value / 1000).toFixed(1)}k`
  return `${(value / 1_000_000).toFixed(1)}M`
}
