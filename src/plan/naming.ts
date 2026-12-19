// How work is named, as a team would name it (#29): an English slug the agent proposes, the
// Conventional Commit type of the change, an optional issue, and a branch built from them.
// Pure, so plan and build apply exactly the same rules.

import { createHash } from 'node:crypto'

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
  return 'Name the work with 2 to 5 English words in kebab-case, such as finance-tracker-cli.'
}

export function isWorkType(value: string): value is WorkType {
  return (WORK_TYPES as readonly string[]).includes(value)
}

export function typeProblem(value: string): string | null {
  return isWorkType(value) ? null : `The type must be one of: ${WORK_TYPES.join(', ')}.`
}

/** A positive issue number, or null when the text is not one. */
export function parseIssue(value: string): number | null {
  const number = Number(value)
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(number) ? number : null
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

// A tracker title is the person's name for the work. Use a short suffix only for a collision.
export function taskSlug(title: string, id: string, occupied: (slug: string) => boolean): string {
  const words =
    title
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  const meaningful = words.filter(
    (word) => !['a', 'an', 'the', 'in', 'of', 'to', 'for', 'and'].includes(word),
  )
  const stem = (meaningful.length ? meaningful : words)
    .slice(0, 5)
    .join('-')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '')
  const slug = stem.includes('-') ? stem : `${stem.slice(0, SLUG_MAX - 5) || 'new'}-task`
  if (!occupied(slug)) return slug
  const suffix = /^\d{1,10}$/.test(id)
    ? id
    : createHash('sha256').update(id).digest('hex').slice(0, 8)
  for (let index = 0; ; index++) {
    const tail = index ? `${suffix}${index}` : suffix
    const base = slug
      .split('-')
      .slice(0, 4)
      .join('-')
      .slice(0, SLUG_MAX - tail.length - 1)
      .replace(/-+$/, '')
    const candidate = `${base}-${tail}`
    if (!occupied(candidate)) return candidate
  }
}
