export const CHECKS: readonly string[]
export function channelOf(version: string): 'next' | 'latest'
export function releaseProblems(given: {
  tag: string
  version: string
  inMain: boolean
  runs: readonly { name: string; conclusion: string | null; started_at: string }[]
  changelog: readonly string[]
  date: string | undefined
}): string[]
export function release(root: string, args: readonly string[], env?: NodeJS.ProcessEnv): string
