// How work is named, as a team would name it (#29): an English slug the agent proposes, the
// Conventional Commit type of the change, an optional issue, and a branch built from them.
// Pure, so plan and build apply exactly the same rules.

import { createHash } from 'node:crypto'
import { WORK_TYPES, type WorkType } from '../contracts/work-types.js'

/** How a branch is named when neither the repository nor the person says it. */
export const DEFAULT_BRANCH_PATTERN = '{type}/{issue}-{slug}'

const SLUG = /^[a-z0-9]+(-[a-z0-9]+){1,4}$/

const SLUG_MAX = 40

/**
 * Why a name for the work is not good, or null. It becomes a folder, a branch and an argument, so
 * it has only small letters, numbers and hyphens.
 */
export function slugProblem(slug: string): string | null {
  if (SLUG.test(slug) && slug.length <= SLUG_MAX) return null
  return 'Name the work with 2 to 5 English words in kebab-case, such as finance-tracker-cli.'
}

/** Whether it is a type of commit that a branch and a pull request can have here. */
export function isWorkType(value: string): value is WorkType {
  return (WORK_TYPES as readonly string[]).includes(value)
}

/** Why a type cannot be used, or null. */
export function typeProblem(value: string): string | null {
  return isWorkType(value) ? null : `The type must be one of: ${WORK_TYPES.join(', ')}.`
}

interface WorkName {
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

/**
 * A name for the work made from the title of its task, which is the one that the person knows. It
 * has something of its id at the end only when another work took the name.
 */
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
