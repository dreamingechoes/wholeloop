interface Versioned {
  version?: string
}
export function changelogProblems(files: {
  changelog: string
  manifest: Versioned
  lock: Versioned & { packages?: Record<string, Versioned> }
}): string[]
export function changelogProblemsIn(root: string): string[]
