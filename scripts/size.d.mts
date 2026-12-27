// Types for scripts/size.mjs, which the gate runs and the tests call.
export function functionsOf(text: string): { name: string; line: number; lines: number }[]
export function sizeProblems(root: string): string[]
