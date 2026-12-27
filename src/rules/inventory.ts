// Clients supply their own guidance names and skill directories. The loop only uses local sources.
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { detectSession } from '../agent/session.js'
import { findHook, type HookName, hooksFolder } from '../build/hooks.js'
import { CONFIG_PATH, type Config, readConfig, readSharedConfig } from '../check/config.js'
import type { repositoryRule } from '../contracts/rules.js'
import type { Value } from '../contracts/schema.js'
import { hostFor } from '../hosts/index.js'
import { RECORD, sha256 } from '../install/files.js'
import { mainRoot } from '../shared/git.js'
import { markdownHeadings } from '../shared/markdown-headings.js'
import { commitClauses } from './commit.js'
import { inside, repositoryEntries, repositoryFile } from './files.js'
import { knowledgeRules } from './knowledge.js'
import { changeScope, matchesRule, relevantKnowledge } from './matching.js'
import { isAgent, ruleMetadata } from './metadata.js'
import { conflictsFor, resolveRules } from './order.js'

export type RepositoryRule = Value<typeof repositoryRule>
export const STEPS = ['plan', 'build', 'commit', 'pr', 'release', 'review'] as const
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

function guidanceRules(root: string): RepositoryRule[] {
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

/**
 * The first guidance of the repository, which is where a rule that everybody has to see belongs.
 */
export const guidanceFile = (root: string, env: NodeJS.ProcessEnv) =>
  orderedGuidance(root, env)[0]?.file ?? null

/**
 * The skills of the repository itself. The ones that `wl` installed there are left out, unless
 * somebody changed them.
 */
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
      const metadata = ruleMetadata(text, entry)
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

function commitSources(root: string): RepositoryRule[] {
  const config = found(root, 'commit convention', CONVENTIONS).filter(
    ({ file }) =>
      !file.startsWith('package.') ||
      /^\s*["']?commitlint["']?\s*:/m.test(repositoryFile(root, file) ?? '') ||
      /"commitlint"\s*:\s*\{/.test(repositoryFile(root, file) ?? ''),
  )
  const folder = hooksFolder(root)
  const hooks = HOOKS.flatMap((name): RepositoryRule[] => {
    const path = findHook(root, name, folder)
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

/**
 * The pull request templates that count: the one of the settings, or else those that the code host
 * would use.
 */
export function templates(root: string) {
  // The team's own setting is the only thing that replaces what the code host reads (#468).
  const chosen = localConfig(root, readSharedConfig)?.['pr-template']
  if (chosen === 'built-in') return []
  if (typeof chosen === 'string' && chosen && chosen !== 'detect')
    return found(root, 'template', [chosen])
  const host = hostFor(mainRoot(root) ?? root, {})
  return found(root, 'template', host.templateFiles(root))
}

const contributions = (root: string) =>
  found(
    root,
    'contribution',
    LOCATIONS.flatMap((base) => CONTRIBUTION.map((name) => join(base, name))),
  )
const ownership = (root: string) =>
  found(root, 'ownership', ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'])

/** Every document with rules, for `wl rules`. It does not choose between them. */
export function repositoryRules(root: string, env: NodeJS.ProcessEnv): RepositoryRule[] {
  // The person's own settings are not a document of the repository, so only a shared file counts.
  const config = localConfig(root, readSharedConfig)
  const settings: RepositoryRule[] =
    config && ('branch' in config || 'approvals' in config)
      ? [{ kind: 'guidance', file: CONFIG_PATH, name: 'settings' }]
      : []
  return [
    ...ruleSources(root, env, false),
    ...settings,
    ...templates(root),
    ...commitSources(root),
    ...ownership(root),
    ...repositorySkills(root, env),
  ]
}

function ruleSources(root: string, env: NodeJS.ProcessEnv, onlyActive = true): RepositoryRule[] {
  const guidance = orderedGuidance(root, env, onlyActive)
  return [...guidance, ...contributions(root), ...knowledgeRules(root, guidance)]
}

/**
 * The documents whose explicit settings can decide something. An agent of the repository is not
 * one.
 */
export function ruleDocuments(
  root: string,
  env: NodeJS.ProcessEnv,
  onlyActive = true,
): RepositoryRule[] {
  return ruleSources(root, env, onlyActive).filter((rule) => !isAgent(rule))
}

function localConfig(root: string, read = readConfig): Config | null {
  try {
    return read(root)
  } catch {
    // The configuration command reports malformed configuration. Rules can still list sources.
    return null
  }
}

/** What the documents and the settings decide together, with the ones that lost. */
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

/** Where two sources say different things, with the one that counts and why. */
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

/**
 * The rules to read in this step, for these files. It leaves the rest out, because everything that
 * is named is read by the model and paid for.
 */
export function rulesFor(
  root: string,
  env: NodeJS.ProcessEnv,
  step: RuleStep,
  description = '',
  paths?: readonly string[],
) {
  const active = detectSession(env)?.client
  const context = changeScope(description, paths)
  const docs = ruleSources(root, env)
  const { branch, approvals, cadence, conflicts } = resolveRules(
    root,
    env,
    docs.filter((rule) => !isAgent(rule)).map(({ file }) => file),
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
    relevantKnowledge(source, context, step)
  const matching = repositorySkills(root, env).filter((rule) => matchesRule(rule, context, step))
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
    ...(template
      ? [
          {
            ...template,
            applies: [
              template.file.startsWith('.gitlab/')
                ? 'merge request template'
                : 'pull request template',
            ],
          },
        ]
      : []),
    ...(step === 'pr' || step === 'review' ? ownership(root).slice(0, 1) : []),
    ...(step === 'review'
      ? found(root, 'guidance', [
          'REVIEW.md',
          'REVIEW_CHECKLIST.md',
          '.github/REVIEW_CHECKLIST.md',
          '.github/review-checklist.md',
          'docs/review-checklist.md',
        ])
      : []),
    ...unique,
  ]
}

/** The rules as a field of an answer, which is not there when there are none. */
export const rulesPayload = (rules: RepositoryRule[]) => (rules.length ? { rules } : {})

/** The rules as the skill shows them, with the ones to read first. */
export function rulesLines(rules: RepositoryRule[]): string[] {
  if (!rules.length) return []
  const paths = rules.map((rule) => {
    const { file, kind, name, applies } = rule
    return kind === 'skill' || isAgent(rule)
      ? `${name} (${file})`
      : applies?.length
        ? `${file} (applied for ${applies.join(', ')})`
        : file
  })
  const skills = rules
    .filter((rule) => rule.kind === 'skill' || isAgent(rule) || rule.knowledgeKind)
    .map(({ file }) => file)
  return [
    `Rules: ${paths.join(', ')}`,
    ...(skills.length ? [`Read ${skills.join(', ')} before this step.`] : []),
  ]
}
