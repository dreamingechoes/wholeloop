// Types for scripts/explained.mjs, which the gate runs and the tests call.
export function exportsOf(
  text: string,
): { kind: string; name: string; line: number; comment: string | null }[]
export function repeatsName(name: string, comment: string): boolean
export function needsAnother(comment: string): boolean
export function explainedProblems(root: string): string[]
