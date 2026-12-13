// Clients supply their own guidance names and skill directories. The loop only uses local sources.
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { findHook, type HookName } from '../build/hooks.js'
import { detectSession } from '../cli/session.js'
import type { repositoryRule } from '../contracts/rules.js'
import type { Value } from '../contracts/schema.js'
import { RECORD, sha256 } from '../install/files.js'
import { mainRoot } from '../shared/git.js'
import { inside, repositoryEntries, repositoryFile } from './files.js'

export type RepositoryRule = Value<typeof repositoryRule>
export const STEPS = ['plan', 'build', 'commit', 'pr', 'release'] as const
export type RuleStep = (typeof STEPS)[number]
const LOCATIONS = ['.github', '.', 'docs']
const SCRIPTS = ['js', 'cjs', 'mjs', 'ts', 'cts', 'mts']
const CONVENTIONS = [
  'package.json',
  'package.yaml',
  '.commitlintrc',
  ...['json', 'yaml', 'yml', ...SCRIPTS].map((suffix) => `.commitlintrc.${suffix}`),
  ...SCRIPTS.map((suffix) => `commitlint.config.${suffix}`),
]
const HOOKS: HookName[] = ['pre-commit', 'commit-msg']
const CONTRIBUTION = ['CONTRIBUTING.md', 'CONTRIBUTING']

function found(root: string, kind: RepositoryRule['kind'], files: string[]): RepositoryRule[] {
  return files.flatMap((file) => (repositoryFile(root, file) === null ? [] : [{ kind, file }]))
}

export function guidanceRules(root: string): RepositoryRule[] {
  const clients = new Map<string, string[]>()
  for (const adapter of Object.values(ADAPTERS))
    for (const file of new Set([...(adapter.guidanceOverrides ?? []), ...adapter.guidanceFiles]))
      clients.set(file, [...(clients.get(file) ?? []), adapter.id])
  return [
    ...found(root, 'guidance', ['AGENTS.md']),
    ...found(root, 'guidance', [...clients.keys()]).map((rule) => ({
      ...rule,
      clients: clients.get(rule.file) ?? [],
    })),
  ]
}

export function repositorySkills(root: string, env: NodeJS.ProcessEnv): RepositoryRule[] {
  const context = { root, env, home: env.HOME || homedir() }
  const files = new Map<string, RepositoryRule>()
  for (const adapter of Object.values(ADAPTERS)) {
    const dir = adapter.skillsDir('project', context)
    if (!inside(root, dir)) continue
    const owned = installedFiles(root, relative(root, dir))
    for (const entry of repositoryEntries(root, dir)) {
      const skill = join(entry, 'SKILL.md')
      const file = relative(root, join(dir, skill))
      const text = repositoryFile(root, file)
      if (!text || owned.get(skill) === sha256(text)) continue
      const metadata = skillMetadata(text, entry)
      if (!metadata) continue
      const previous = files.get(file)
      files.set(file, {
        kind: 'skill',
        file,
        ...metadata,
        clients: [...(previous?.clients ?? []), adapter.id],
      })
    }
  }
  return [...files.values()].sort((a, b) => a.file.localeCompare(b.file))
}

function installedFiles(root: string, dir: string): Map<string, string> {
  try {
    const record = JSON.parse(repositoryFile(root, join(dir, RECORD)) ?? '{}')
    return new Map(
      Array.isArray(record.files)
        ? record.files.map((file: { path: string; sha256: string }) => [file.path, file.sha256])
        : [],
    )
  } catch {
    return new Map()
  }
}

function skillMetadata(text: string, folder: string) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1]
  if (!header) return null
  const name = (/^name:\s*(.+)$/m.exec(header)?.[1] ?? folder).trim().replace(/^["']|["']$/g, '')
  const description = /^description:[ \t]*(.*)((?:\r?\n[ \t]+.*)*)/m.exec(header)
  const summary =
    description &&
    `${(description[1] ?? '').replace(/^[>|][-+]?$/, '')} ${description[2] ?? ''}`
      .trim()
      .replace(/^["']|["']$/g, '')
      .replace(/\s+/g, ' ')
  return summary && /^[a-z0-9][a-z0-9-]*$/.test(name) ? { name, description: summary } : null
}

export function commitSources(root: string): RepositoryRule[] {
  const config = found(root, 'commit convention', CONVENTIONS).filter(
    ({ file }) =>
      !file.startsWith('package.') ||
      /^\s*["']?commitlint["']?\s*:/m.test(repositoryFile(root, file) ?? '') ||
      /"commitlint"\s*:\s*\{/.test(repositoryFile(root, file) ?? ''),
  )
  const hooks = HOOKS.flatMap((name): RepositoryRule[] => {
    const path = findHook(root, name)
    if (!path) return []
    const local = inside(root, path) ? root : mainRoot(root)
    return local && inside(local, path) && repositoryFile(local, path) !== null
      ? [{ kind: 'commit hook', file: relative(local, path), name }]
      : []
  })
  return [...config, ...hooks]
}

function templates(root: string) {
  const direct = found(
    root,
    'template',
    LOCATIONS.flatMap((base) =>
      repositoryEntries(root, base)
        .filter((name) => name.toLowerCase() === 'pull_request_template.md')
        .map((name) => join(base, name)),
    ),
  )
  const folders = LOCATIONS.map((base) => join(base, 'PULL_REQUEST_TEMPLATE'))
  return [
    ...direct,
    ...found(
      root,
      'template',
      folders.flatMap((dir) =>
        repositoryEntries(root, dir)
          .filter((name) => /\.md$/i.test(name))
          .map((name) => join(dir, name)),
      ),
    ),
  ]
}

const contributions = (root: string) =>
  found(
    root,
    'contribution',
    LOCATIONS.flatMap((base) => CONTRIBUTION.map((name) => join(base, name))),
  )
const ownership = (root: string) =>
  found(root, 'ownership', ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'])

export function repositoryRules(root: string, env: NodeJS.ProcessEnv): RepositoryRule[] {
  return [
    ...guidanceRules(root),
    ...contributions(root),
    ...templates(root),
    ...commitSources(root),
    ...ownership(root),
    ...repositorySkills(root, env),
  ]
}

const COMMON = new Set([
  'about',
  'before',
  'change',
  'code',
  'edit',
  'file',
  'follow',
  'from',
  'have',
  'make',
  'need',
  'only',
  'repository',
  'skill',
  'team',
  'that',
  'their',
  'this',
  'when',
  'with',
  'work',
])
const words = (value: string) =>
  new Set(
    (value.toLowerCase().match(/[a-z][a-z-]{2,}/g) ?? [])
      .flatMap((word) => word.split('-'))
      .map((word) => word.replace(/s$/, ''))
      .filter((word) => word.length >= 3 && !COMMON.has(word)),
  )

function matchesSkill(rule: RepositoryRule, work: Set<string>): boolean {
  const name = words(rule.name ?? '')
  if (name.size && [...name].every((word) => work.has(word))) return true
  const description = words(rule.description ?? '')
  return (
    [...description].filter((word) => work.has(word)).length >= Math.min(2, description.size || 2)
  )
}

export function rulesFor(root: string, env: NodeJS.ProcessEnv, step: RuleStep, description = '') {
  const active = detectSession(env)?.client
  const applies = (rule: RepositoryRule) =>
    !active || !rule.clients || rule.clients.includes(active)
  const context = words(`${step} ${description}`)
  const guidance = guidanceRules(root).filter(applies)
  const overrides = active ? ADAPTERS[active]?.guidanceOverrides : undefined
  const replacesShared = guidance.some(({ file }) => overrides?.includes(file))
  return [
    ...guidance.filter(({ file }) => !replacesShared || file !== 'AGENTS.md'),
    ...contributions(root).slice(0, 1),
    ...(step === 'commit' ? commitSources(root) : []),
    ...(step === 'pr' ? [...templates(root).slice(0, 1), ...ownership(root).slice(0, 1)] : []),
    ...repositorySkills(root, env).filter((rule) => applies(rule) && matchesSkill(rule, context)),
  ]
}

export const rulesPayload = (rules: RepositoryRule[]) => (rules.length ? { rules } : {})

export function rulesLines(rules: RepositoryRule[]): string[] {
  if (!rules.length) return []
  const paths = rules.map(({ file, kind, name }) => (kind === 'skill' ? `${name} (${file})` : file))
  const skills = rules.filter(({ kind }) => kind === 'skill').map(({ file }) => file)
  return [
    `Rules: ${paths.join(', ')}`,
    ...(skills.length ? [`Read ${skills.join(', ')} before this step.`] : []),
  ]
}
