// Ownership matches paths on the branch and only suggests reviewers. Later matching rules win.
const OWNER = /^(?:@[\w.-]+(?:\/[\w.-]+)?|[^@\s]+@[^@\s]+\.[^@\s]+)$/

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
