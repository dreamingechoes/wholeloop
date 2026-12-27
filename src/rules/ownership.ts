// Ownership matches paths on the branch and only suggests reviewers. Later matching rules win.
const OWNER = /^(?:@[\w.-]+(?:\/[\w.-]+)?|[^@\s]+@[^@\s]+\.[^@\s]+)$/

/**
 * A pattern of an owners file as an expression, or null when it uses something that `wl` does not
 * read.
 */
export function pathPattern(pattern: string): RegExp | null {
  if (!pattern || /^[!#]/.test(pattern) || /[[\]\\]/.test(pattern)) return null
  const rooted = pattern.startsWith('/')
  const directory = pattern.endsWith('/')
  const path = pattern.replace(/^\//, '').replace(/\/$/, '')
  if (!path) return null
  const prefix = rooted || path.includes('/') ? '^' : '(?:^|/)'
  const regex = path.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|]/g, (part) => {
    if (part === '**/') return '(?:.*/)?'
    if (part === '**') return '.*'
    if (part === '*') return '[^/]*'
    if (part === '?') return '[^/]'
    return `\\${part}`
  })
  const suffix = directory ? '/' : /[*?]$/.test(path) ? '$' : '(?:/|$)'
  return new RegExp(`${prefix}${regex}${suffix}`)
}

/**
 * The owners of the given paths, without repeating any. The last rule that matches counts, as the
 * code hosts do.
 */
export function suggestedReviewers(text: string, paths: readonly string[]): string[] {
  const rules = text
    .split('\n')
    .flatMap((line) => {
      const [pattern = '', ...names] = (line.split(/\s*#/)[0] ?? '').trim().split(/\s+/)
      const matches = pathPattern(pattern)
      return matches && names.every((name) => OWNER.test(name)) ? [{ matches, names }] : []
    })
    .reverse()
  return [
    ...new Set(
      paths.flatMap((path) => rules.find(({ matches }) => matches.test(path))?.names ?? []),
    ),
  ]
}
