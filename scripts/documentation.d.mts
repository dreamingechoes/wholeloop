interface CommandUsage {
  summary: string
  usage: readonly string[]
}
interface Moment {
  title: string
  commands: readonly string[]
}
export function commandDocument(
  commands: Record<string, CommandUsage>,
  moments: readonly Moment[],
): string
export function extensionDocument(text: string, adapter: string, recipe: string): string
export function brokenLinks(root: string, file: string, text: string): string[]
export function undocumentedSettings(root: string, keys: readonly string[]): string[]
export function documentationProblems(
  root: string,
  commands: Record<string, CommandUsage>,
  moments: readonly Moment[],
): string[]
