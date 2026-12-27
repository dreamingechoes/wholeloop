export function partProblems(root: string): string[]
export function shownExamples(root: string): { path: string; command: string; output: string }[]
export function exampleProblems(
  root: string,
  recorded: Readonly<Record<string, string>>,
  byHand?: Readonly<Record<string, string>>,
  inStories?: Readonly<Record<string, string>>,
): string[]
export function messageProblems(root: string, code: string): string[]
export function codeOf(root: string): string
export function commentProblems(root: string, paths: readonly string[]): string[]
export function diagramProblems(root: string, paths: readonly string[]): string[]
