interface CommandUsage {
  summary: string
  usage: readonly string[]
}
export function commandDocument(commands: Record<string, CommandUsage>): string
export function extensionDocument(text: string, adapter: string, recipe: string): string
export function brokenLinks(root: string, file: string, text: string): string[]
export function documentationProblems(
  root: string,
  commands: Record<string, CommandUsage>,
): string[]
