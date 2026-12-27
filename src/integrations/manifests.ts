// Look for declared dependencies without evaluating a project's manifest as code (#309).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Where a project declares what it uses. One that is not here only means that no recipe is proposed
 * because of it.
 */
export const MANIFESTS = ['package.json', 'Gemfile', 'pyproject.toml', 'go.mod'] as const
export type Manifest = (typeof MANIFESTS)[number]
const normalizedPython = (name: string) => name.toLowerCase().replace(/[-_.]+/g, '-')

function packageNames(text: string): string[] {
  try {
    const value = JSON.parse(text)
    return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap(
      (key) => Object.keys(value?.[key] ?? {}),
    )
  } catch {
    return []
  }
}

function pythonNames(text: string): string[] {
  // Standard arrays and Poetry tables are written differently. Ignore comments and project names.
  const sections = text.split(/^[ \t]*\[([^\]\n]+)\][ \t]*(?:#.*)?$/m)
  const names: string[] = []
  for (let index = 1; index < sections.length; index += 2) {
    const section = sections[index] ?? ''
    const body = (sections[index + 1] ?? '').replace(/^[ \t]*#.*$/gm, '')
    if (/^tool\.poetry\.(?:group\.[\w-]+\.)?(?:dev-)?dependencies$/.test(section)) {
      for (const match of body.matchAll(/^\s*["']?([\w.-]+)["']?\s*=/gm))
        if (match[1]) names.push(match[1])
      continue
    }
    const requirements =
      section === 'project'
        ? (body.match(
            /^[ \t]*dependencies[ \t]*=[ \t]*\[((?:"(?:\\.|[^"\\])*"|'[^']*'|[^\]"'])*?)\]/m,
          )?.[1] ?? '')
        : section === 'project.optional-dependencies' || section === 'dependency-groups'
          ? body
          : ''
    for (const match of requirements
      .replace(/[ \t]+#.*$/gm, '')
      .matchAll(/(?:^|[\s,[])["']([\w.-]+)(?=[\s[\]"';<>=!~@])/g))
      if (match[1]) names.push(match[1])
  }
  return names.map(normalizedPython)
}

/** The names that a manifest declares, or none when it cannot be read. */
export function dependencyNames(root: string, manifest: Manifest): Set<string> {
  let source: string
  try {
    source = readFileSync(join(root, manifest), 'utf8')
  } catch {
    return new Set()
  }
  if (manifest === 'package.json') return new Set(packageNames(source))
  if (manifest === 'pyproject.toml') return new Set(pythonNames(source))
  if (manifest === 'Gemfile')
    return new Set(
      [...source.matchAll(/^\s*gem\s*\(?\s*["']([^"']+)["']/gm)].map((match) => match[1] ?? ''),
    )
  const requires = [...source.matchAll(/^\s*require\s+(?:\(([\s\S]*?)\)|([^\n]+))/gm)]
  return new Set(
    requires.flatMap(([, block, line]) =>
      (block ?? line ?? '')
        .split('\n')
        .map((row) => /^\s*([^\s/][^\s]*)\s+v\d/.exec(row)?.[1] ?? '')
        .filter(Boolean),
    ),
  )
}

/** Whether a dependency is there, by the rules for names of its language. */
export function dependencyFound(manifest: Manifest, names: Set<string>, name: string) {
  return names.has(manifest === 'pyproject.toml' ? normalizedPython(name) : name)
}
