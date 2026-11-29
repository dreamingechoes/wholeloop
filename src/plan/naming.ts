// How work is named, as a team would name it (#29): an English slug the agent proposes, the
// Conventional Commit type of the change, an optional issue, and a branch built from them.
// Pure, so plan and build apply exactly the same rules.

export const WORK_TYPES = [
  'feat',
  'fix',
  'refactor',
  'perf',
  'docs',
  'test',
  'build',
  'ci',
  'chore',
] as const
export type WorkType = (typeof WORK_TYPES)[number]

export const DEFAULT_BRANCH_PATTERN = '{type}/{issue}-{slug}'

const SLUG = /^[a-z0-9]+(-[a-z0-9]+){1,4}$/
const SLUG_MAX = 40

export function slugProblem(slug: string): string | null {
  if (SLUG.test(slug) && slug.length <= SLUG_MAX) return null
  return 'Name the work with 2 to 5 English words in kebab-case, for example: wl plan start finance-tracker-cli "<idea>"'
}

export function isWorkType(value: string): value is WorkType {
  return (WORK_TYPES as readonly string[]).includes(value)
}

export function typeProblem(value: string): string | null {
  return isWorkType(value) ? null : `The type must be one of: ${WORK_TYPES.join(', ')}.`
}

/** A positive issue number, or null when the text is not one. */
export function parseIssue(value: string): number | null {
  return /^[1-9]\d*$/.test(value) ? Number(value) : null
}

export interface WorkName {
  slug: string
  type: WorkType
  issue: number | null
}

/**
 * The branch for a piece of work. Without an issue, `{issue}` and the separator right after it
 * are dropped, so the default pattern gives `feat/finance-tracker-cli`.
 */
export function branchName(pattern: string, { slug, type, issue }: WorkName): string {
  const withIssue =
    issue === null
      ? pattern.replace(/\{issue\}[-_./]?/g, '')
      : pattern.replaceAll('{issue}', `${issue}`)
  return withIssue.replaceAll('{type}', type).replaceAll('{slug}', slug)
}
