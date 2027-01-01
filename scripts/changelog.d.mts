interface Versioned {
  version?: string
}
export function changelogProblems(files: {
  changelog: string
  manifest: Versioned
  lock: Versioned & { packages?: Record<string, Versioned> }
}): string[]
export function changelogProblemsIn(root: string): string[]
export function notesOf(changelog: string, version: string): { text: string; date?: string } | null
