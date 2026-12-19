// Clients supply their own guidance names and skill directories. The loop only uses local sources.
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { findHook, type HookName } from '../build/hooks.js'
import { CONFIG_PATH, type Config, readConfig } from '../check/config.js'
import { detectSession } from '../cli/session.js'
import type { repositoryRule } from '../contracts/rules.js'
import type { Value } from '../contracts/schema.js'
import { RECORD, sha256 } from '../install/files.js'
import { mainRoot } from '../shared/git.js'
import { markdownHeadings } from '../shared/markdown-headings.js'
import { commitClauses } from './commit.js'
import { inside, repositoryEntries, repositoryFile } from './files.js'
import { knowledgeRules, visualWork, writingWork } from './knowledge.js'
import { conflictsFor, resolveRules } from './order.js'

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

function orderedGuidance(root: string, env: NodeJS.ProcessEnv, onlyActive = true) {
  const active = detectSession(env)?.client
  const overrides = active ? (ADAPTERS[active]?.guidanceOverrides ?? []) : []
  const rules = guidanceRules(root).filter(
    (rule) => !onlyActive || !active || !rule.clients || rule.clients.includes(active),
  )
  return [
    ...rules.filter(({ file }) => overrides.includes(file)),
    ...rules.filter(({ file }) => !overrides.includes(file)),
  ]
}

export const guidanceFile = (root: string, env: NodeJS.ProcessEnv) =>
  orderedGuidance(root, env)[0]?.file ?? null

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
    const local = !path || inside(root, path) ? root : mainRoot(root)
    if (!local) return []
    const file = path && inside(local, path) ? relative(local, path) : null
    // Git runs the shim, but the repository rule is the hook the team wrote.
    const written = !file || file.startsWith('.husky/_/') ? `.husky/${name}` : file
    return repositoryFile(local, written) !== null
      ? [{ kind: 'commit hook', file: written, name }]
      : []
  })
  return [...config, ...hooks]
}

export function templates(root: string) {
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
  const config = localConfig(root)
  const settings: RepositoryRule[] =
    config && ('branch' in config || 'approvals' in config)
      ? [{ kind: 'guidance', file: CONFIG_PATH, name: 'settings' }]
      : []
  return [
    ...ruleDocuments(root, env, false),
    ...settings,
    ...templates(root),
    ...commitSources(root),
    ...ownership(root),
    ...repositorySkills(root, env),
  ]
}

export function ruleDocuments(
  root: string,
  env: NodeJS.ProcessEnv,
  onlyActive = true,
): RepositoryRule[] {
  const guidance = orderedGuidance(root, env, onlyActive)
  return [...guidance, ...contributions(root), ...knowledgeRules(root, guidance)]
}

function localConfig(root: string): Config | null {
  try {
    return readConfig(root)
  } catch {
    // The configuration command reports malformed configuration. Rules can still list sources.
    return null
  }
}

export function repositoryPreferences(
  root: string,
  env: NodeJS.ProcessEnv,
  config = localConfig(root),
) {
  const documents = ruleDocuments(root, env)
  return resolveRules(
    root,
    env,
    documents.map(({ file }) => file),
    config,
  )
}

export function repositoryConflicts(root: string, env: NodeJS.ProcessEnv, rules: RepositoryRule[]) {
  const { conflicts } = repositoryPreferences(root, env)
  const convention = rules.filter(({ kind }) => kind === 'commit convention')
  const headers = ({ file }: RepositoryRule) =>
    commitClauses(repositoryFile(root, file) ?? '').map(({ name, rule }) => ({
      name,
      file,
      value: rule
        .slice(1)
        .map((part) => part?.replace(/[\s'"]/g, ''))
        .filter(Boolean)
        .join(', '),
    }))
  const [first, ...others] = convention
  const otherHeaders = others.flatMap(headers)
  const commitConflicts = first
    ? headers(first).flatMap(({ name, ...chosen }) =>
        conflictsFor(
          name,
          chosen,
          otherHeaders
            .filter((rule) => rule.name === name)
            .map(({ file, value }) => ({ file, value })),
        ),
      )
    : []
  const [template, ...alternativeTemplates] = rules.filter(({ kind }) => kind === 'template')
  const shape = ({ file }: RepositoryRule) => ({
    file,
    value:
      markdownHeadings(repositoryFile(root, file) ?? '')
        .map(({ title }) => title)
        .join(', ') || 'no headings',
  })
  return [
    ...conflicts,
    ...commitConflicts,
    ...(template
      ? conflictsFor('pull request template', shape(template), alternativeTemplates.map(shape))
      : []),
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

function matchesSkill(rule: RepositoryRule, work: Set<string>, description: string): boolean {
  if (visualWork(rule.description ?? '') && visualWork(description)) return true
  if (writingWork(rule.description ?? '') && writingWork(description)) return true
  const name = words(rule.name ?? '')
  if (name.size && [...name].every((word) => work.has(word))) return true
  const described = words(rule.description ?? '')
  return [...described].filter((word) => work.has(word)).length >= Math.min(2, described.size || 2)
}

export function rulesFor(root: string, env: NodeJS.ProcessEnv, step: RuleStep, description = '') {
  const active = detectSession(env)?.client
  const context = words(`${step} ${description}`)
  const docs = ruleDocuments(root, env)
  const { branch, approvals, cadence, conflicts } = resolveRules(
    root,
    env,
    docs.map(({ file }) => file),
    localConfig(root),
  )
  const used = [
    ...(step === 'plan' || step === 'build'
      ? [
          { rule: 'branch', source: branch },
          { rule: 'approvals', source: approvals },
        ]
      : []),
    ...(step === 'commit' ? [{ rule: 'commit cadence', source: cadence }] : []),
  ]
  const conventions = step === 'commit' ? commitSources(root) : []
  const [convention] = conventions.filter(({ kind }) => kind === 'commit convention')
  const [template] = step === 'pr' ? templates(root) : []
  const configured = used.filter(
    ({ rule, source }) =>
      source?.file === CONFIG_PATH && conflicts.some((conflict) => conflict.rule === rule),
  )
  const configRule: RepositoryRule[] = configured.length
    ? [{ kind: 'guidance', file: CONFIG_PATH, applies: configured.map(({ rule }) => rule) }]
    : []
  const relevant = (source: RepositoryRule) =>
    used.some(({ source: chosen }) => chosen?.file === source.file) ||
    !source.knowledgeKind ||
    source.knowledgeKind === 'repository' ||
    (source.knowledgeKind === 'design' && visualWork(description)) ||
    (source.knowledgeKind === 'writing' && writingWork(description)) ||
    (source.knowledgeKind === 'templates' && ['plan', 'pr', 'release'].includes(step))
  const matching = repositorySkills(root, env).filter((rule) =>
    matchesSkill(rule, context, description),
  )
  // A skill is read as repository guidance. Prefer an active client's copy when
  // several clients expose the same named skill.
  const skills = [...matching].sort(
    (a, b) =>
      Number(Boolean(b.clients?.includes(active ?? ''))) -
      Number(Boolean(a.clients?.includes(active ?? ''))),
  )
  const unique = skills.filter(
    (rule, index) => skills.findIndex((other) => other.name === rule.name) === index,
  )
  return [
    ...docs.filter(relevant).map((source) => {
      const selected = used
        .filter((item) => item.source?.file === source.file)
        .map(({ rule }) => rule)
      return selected.length ? { ...source, applies: selected } : source
    }),
    ...configRule,
    ...conventions.map((rule) =>
      rule === convention ? { ...rule, applies: ['commit convention'] } : rule,
    ),
    ...(template ? [{ ...template, applies: ['pull request template'] }] : []),
    ...(step === 'pr' ? ownership(root).slice(0, 1) : []),
    ...unique,
  ]
}

export const rulesPayload = (rules: RepositoryRule[]) => (rules.length ? { rules } : {})

export function rulesLines(rules: RepositoryRule[]): string[] {
  if (!rules.length) return []
  const paths = rules.map(({ file, kind, name, applies }) =>
    kind === 'skill'
      ? `${name} (${file})`
      : applies?.length
        ? `${file} (applied for ${applies.join(', ')})`
        : file,
  )
  const skills = rules
    .filter(({ kind, knowledgeKind }) => kind === 'skill' || knowledgeKind)
    .map(({ file }) => file)
  return [
    `Rules: ${paths.join(', ')}`,
    ...(skills.length ? [`Read ${skills.join(', ')} before this step.`] : []),
  ]
}
