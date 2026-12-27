// The one place that reads and writes the settings of a repository, so their format is defined
// once: the .wholeloop/config.json a team shares and the person's own, which stay in the per-user
// store (#463). The agent never writes either by hand: wl config add-check does it (#27).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import type { Kind } from '../angles/files.js'
import { LATER_POINTS, MERGE_METHODS } from '../contracts/policy.js'
import { outputTokens } from '../cost/budget.js'
import { NOTICE_KINDS, quietHours } from '../factory/notice-rules.js'
import {
  ASSIGNED,
  DEFAULT_PRIORITIES,
  INCOMPLETE,
  type Incomplete,
  parseOrder,
  parseStates,
  QUEUE_ORDER,
  QUEUE_STATES,
} from '../factory/order.js'
import { parseRules } from '../guides/rules.js'
import { DEFAULT_PLAN_ANGLES, DEFAULT_PLAN_ROUNDS, PLAN_ANGLE_NAMES } from '../plan/angles.js'
import { checkpointDays } from '../plan/checkpoint-days.js'
import { isLevel, LEVELS } from '../plan/difficulty.js'
import { DEFAULT_BRANCH_PATTERN } from '../plan/naming.js'
import type { Reviewed } from '../review/angle-files.js'
import {
  ANGLE_NAMES,
  DEFAULT_ANGLES,
  DEFAULT_ROUNDS,
  MAX_ANGLES,
  MAX_MINIMUM,
} from '../review/angles.js'
import { fileAt } from '../shared/commit-files.js'
import { git, mainRoot } from '../shared/git.js'
import { didYouMean } from '../shared/suggest.js'
import { VARIABLE } from '../shared/variables.js'
import { webUrl } from '../shared/web-url.js'
import { parseRule } from '../signals/rules.js'
import { locationEnv, storeRoot } from '../state/location.js'
import { MAX_RESEARCH_ANGLES } from '../state/research-angles.js'
import { readRepositoryState, readUserConfig, writeRepositoryState } from '../state/store.js'
import { conventionsIn, type FoundCommand } from './conventions.js'
import { testLines } from './test-format.js'

export const CONFIG_PATH = '.wholeloop/config.json'
/** How a command names the settings that only this person has, for this repository. */
export const PROJECT_CONFIG = 'your settings for this repository'

export interface Check {
  name: string
  command: string
}

export type Config = Record<string, unknown>

const CHECK_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function configFile(root: string): string {
  return join(root, CONFIG_PATH)
}

export class RepositoryClientDeclaration extends Error {}

/** The settings the repository itself carries, which everyone who clones it shares. */
export function readSharedConfig(root: string): Config | null {
  const file = configFile(root)
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error(`${CONFIG_PATH} must contain a JSON object.`)
  if (Object.keys(parsed).some((key) => key === 'client' || key.startsWith('client.')))
    throw new RepositoryClientDeclaration(
      `${CONFIG_PATH} cannot declare client modules. Loading code from a cloned repository would run it on everyone who opens it. Use wl config set client.<id> <path> in the per-user settings.`,
    )
  return parsed as Config
}

/** The person's own settings for the repository of a checkout, build checkouts included. */
export function readProjectConfig(root: string): Config | null {
  const store = storeRoot(locationEnv())
  if (!existsSync(join(store, 'settings'))) return null
  const value = readRepositoryState(store, 'settings', mainRoot(root) ?? root)
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Config) : null
}

/** What applies in a repository: its shared settings first, then the person's own for it. */
export const readConfig = (root: string): Config | null =>
  withProjectConfig(root, readSharedConfig(root))

export function withProjectConfig(root: string, shared: Config | null): Config | null {
  const project = readProjectConfig(root)
  if (!project || !shared) return shared ?? project
  // Each integration point is a choice of its own, so sharing one does not hide the others.
  const bindings = [project.bindings, shared.bindings].filter(
    (value) => value && typeof value === 'object' && !Array.isArray(value),
  )
  return {
    ...project,
    ...shared,
    ...(bindings.length === 2 ? { bindings: Object.assign({}, ...bindings) } : {}),
  }
}

/** Which of the two a setting comes from, for messages that say where to change it. */
export function configSource(root: string, key: string): string {
  const has = (read: (root: string) => Config | null) => {
    try {
      return read(root)?.[key] !== undefined
    } catch {
      return false
    }
  }
  return !has(readSharedConfig) && has(readProjectConfig) ? PROJECT_CONFIG : CONFIG_PATH
}

/** The checks listed in the config, validated; null when the config does not list any. */
export function configuredChecks(config: Config | null): Check[] | null {
  if (!config || !Array.isArray(config.checks)) return null
  return config.checks.map((entry, index) => {
    const { name, command } = (entry ?? {}) as Partial<Check>
    if (typeof name !== 'string' || typeof command !== 'string' || !name || !command)
      throw new Error(`${CONFIG_PATH} checks[${index}] needs a name and a command.`)
    return { name, command }
  })
}

/** Copy only missing names so the worktree can keep deliberate changes to existing checks. */
export function missingChecks(primary: Config | null, local: Config | null): Check[] {
  const present = new Set((configuredChecks(local) ?? []).map(({ name }) => name))
  return (configuredChecks(primary) ?? []).filter(({ name }) => !present.has(name))
}

/**
 * The config with one check added, or replaced when `replace` is set. Pure, so every rule is
 * tested without touching the disk. Returns a problem instead of a config when it cannot apply.
 */
export function withCheck(
  config: Config | null,
  check: Check,
  replace: boolean,
): { config: Config } | { problem: string } {
  if (!CHECK_NAME.test(check.name))
    return { problem: 'Name the check with lowercase letters, digits and dashes, such as test.' }
  if (!check.command.trim()) return { problem: 'Give the command that runs the check.' }
  const checks = configuredChecks(config) ?? []
  const index = checks.findIndex((existing) => existing.name === check.name)
  if (index >= 0 && !replace)
    return {
      problem: `A check named ${check.name} already exists. Add --replace to change its command.`,
    }
  const next = { name: check.name, command: check.command.trim() }
  const updated =
    index >= 0 ? checks.map((existing, at) => (at === index ? next : existing)) : [...checks, next]
  return { config: { ...config, checks: updated } }
}

/** How much the person approves along the loop (#55). */
export const APPROVALS = ['spec-and-result', 'spec', 'none'] as const
export type Approvals = (typeof APPROVALS)[number]

/** Whether the loop goes on by itself between decision points (#140). */
export const CHAIN = ['on', 'off'] as const
export const WORKTREES = ['on', 'off'] as const
/** Where specs and build checkouts live: the person's own folder or the repository (#460). */
export const WORKSPACES = ['user', 'repository'] as const

/** How far the agent verifies beyond what wl records (#72). */
export const VERIFY = ['criteria', 'standard', 'thorough'] as const
export type Verify = (typeof VERIFY)[number]

export const TEST_SENSITIVITY = ['required', 'reported', 'off'] as const
export type TestSensitivity = (typeof TEST_SENSITIVITY)[number]
/** The usual ways of naming a test, in any language: its folder, or a word before or after its name. */
export const DEFAULT_TEST_PATHS = [
  ...['**/test/**', '**/tests/**', '**/__tests__/**', '**/spec/**', '**/Tests/**', '**/*.Tests/**'],
  ...['**/*.test.*', '**/*.spec.*', '**/*_test.*', '**/*_spec.*', '**/*-test.*', '**/*-spec.*'],
  ...['**/test_*.*', '**/*Test.*', '**/*Tests.*', '**/*Spec.*'],
].join(',')

/** What happens with a signal that deserves a task (#551). */
export const SIGNALS_ACTIONS = ['list', 'propose', 'create'] as const
export type SignalsAction = (typeof SIGNALS_ACTIONS)[number]

/** The place of a correction next to the tasks of the queue (#552). */
export const QUEUE_SIGNALS = ['after', 'before', 'urgent'] as const

type Parsed = { value: string | number } | { problem: string }

/**
 * A header a rehearsal sends to a protected preview (#245). The setting names the variable that
 * holds its value, so the secret never enters the configuration, a command line or the record.
 */
export function previewHeader(value: unknown): { name: string; variable: string } | null {
  const match =
    typeof value === 'string' ? /^([A-Za-z0-9-]+):([A-Za-z_][A-Za-z0-9_]*)$/.exec(value) : null
  return match?.[1] && match[2] ? { name: match[1].toLowerCase(), variable: match[2] } : null
}

function tokenSetting(config: Config | null, key: string, fallback: number): number {
  const value = settingValues(config).find((setting) => setting.key === key)?.value
  return typeof value === 'number' ? value : (outputTokens(String(value ?? '')) ?? fallback)
}

/** The sources that a research here cannot do without: those of the team and those of the person. */
export const requiredSources = (layers: readonly (Config | null)[]): string[] =>
  [
    ...new Set(
      layers.flatMap((layer) => String(settingIn(layer, 'research-required') ?? '').split(',')),
    ),
  ].filter(Boolean)

/** The named sources, or null for all of them. */
export function researchSources(config: Config | null): string[] | null {
  const value = settingValues(config).find(({ key }) => key === 'research-sources')?.value
  return value ? String(value).split(',') : null
}

/** The research budget this repository sets, or the default (#254). */
export const researchBudget = (config: Config | null) =>
  tokenSetting(config, 'research-budget', 30000)

/** The plan budget this repository sets, or the default (#266). */
export const planBudget = (config: Config | null) => tokenSetting(config, 'plan-budget', 10000)
export const prdBudget = (config: Config | null) => tokenSetting(config, 'prd-budget', 25000)

const tokensOf =
  (key: string, example: string) =>
  (value: string): Parsed => {
    const tokens = outputTokens(value)
    return tokens
      ? { value: tokens }
      : { problem: `${key} must be a whole number of output tokens, such as ${example}.` }
  }

export function siteOrigin(value: unknown): string | null {
  const url = typeof value === 'string' ? webUrl(value) : null
  return url && url.pathname === '/' && !url.search && !url.hash ? url.origin : null
}

const clientSetting = (use: string) => ({
  default: '',
  help: `the installed client to use for ${use}`,
  parse: (value: string): Parsed =>
    /^[a-z][a-z0-9-]*$/.test(value) ? { value } : { problem: 'Name a client by its id.' },
})
/** Only the form is judged here: wl config set reads the file, which needs a repository (#468). */
const templateSetting = (use: string, fallback: 'built-in' | 'detect') => ({
  default: fallback,
  help: `${fallback === 'detect' ? 'detect, ' : ''}built-in, or the path of the Markdown file that ${use} follow`,
  parse: (value: string): Parsed =>
    value.trim()
      ? { value: value.trim() }
      : { problem: `Give the path of a Markdown file, or ${fallback}.` },
})
const modelSetting = (use: string) => ({
  default: '',
  help: `the model to use for ${use}`,
  parse: (value: string): Parsed =>
    value.trim()
      ? { value }
      : { problem: 'Name a model or omit --model to use the client default.' },
})
const anglesSetting = (key: string, names: string, help: string) => ({
  default: names,
  help,
  parse: (value: string): Parsed => {
    const names = [...new Set(value.split(',').map((name) => name.trim()))]
    // Which ones exist depends on the files of the repository, so the command that sets it looks.
    if (names.some((name) => !name)) return { problem: `${key} needs a name between commas.` }
    return names.length <= MAX_ANGLES
      ? { value: names.join(',') }
      : { problem: `${key} takes at most ${MAX_ANGLES} angles.` }
  },
})
const minimumSetting = (key: string, before: string) => ({
  default: 'none',
  help: `the score that every angle has to reach before ${before}, 1 to ${MAX_MINIMUM}, or none`,
  parse: (raw: string): Parsed => {
    if (raw === 'none') return { value: raw }
    const value = Number(raw)
    return Number.isInteger(value) && value >= 1 && value <= MAX_MINIMUM
      ? { value }
      : { problem: `${key} must be a whole number from 1 to ${MAX_MINIMUM}, or none.` }
  },
})
const roundsSetting = (key: string, rounds: number, what: string) => ({
  default: rounds,
  help: `how many times ${what} with a minimum is reviewed before it stops for the person`,
  parse: (raw: string): Parsed => {
    const value = Number(raw)
    return Number.isInteger(value) && value >= 1
      ? { value }
      : { problem: `${key} must be a whole number, 1 or more.` }
  },
})
const wholeNumber =
  (key: string, least: number) =>
  (raw: string): Parsed => {
    const value = Number(raw)
    return Number.isSafeInteger(value) && value >= least
      ? { value }
      : { problem: `${key} must be a whole number, ${least} or more.` }
  }
const sourceNames =
  (setting: string, such: string) =>
  (value: string): Parsed => {
    const names = value.split(',').map((name) => name.trim())
    return names.every((name) => /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name))
      ? { value: [...new Set(names)].join(',') }
      : { problem: `${setting} needs names separated by commas, such as ${such}.` }
  }
type AngleField = 'client' | 'model' | 'minimum'
/** A choice for one angle, such as review.security.model (#521) or research.usage.client (#526). */
export function angleSetting(key: string): { kind: Kind; angle: string; field: AngleField } | null {
  const [, kind, angle = '', field] =
    /^(review|research|plan)\.([^.]*)\.(client|model|minimum)$/.exec(key) ?? []
  // A brief has no score, so nothing there can have a minimum.
  return kind && !(kind === 'research' && field === 'minimum')
    ? { kind: kind as Kind, angle, field: field as AngleField }
    : null
}
/** The settings of single angles in one file, which have no place in the fixed list. */
export const angleSettings = (config: Config | null | undefined) =>
  Object.entries(config ?? {}).flatMap(([key, value]) =>
    angleSetting(key) && ((typeof value === 'string' && value.trim()) || typeof value === 'number')
      ? [{ key, value: String(value) }]
      : [],
  )

const RULE_FIELDS = ['when', 'ignore', 'urgent'] as const
type SignalField = (typeof RULE_FIELDS)[number] | 'per-day'
export const DEFAULT_PER_DAY = 3
/** What one source of failures has of its own, such as signals.app-errors.when (#551). */
export function signalSetting(key: string): { source: string; field: SignalField } | null {
  const [, source = '', field] =
    /^signals\.([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\.(when|ignore|urgent|per-day)$/.exec(key) ?? []
  return field ? { source, field: field as SignalField } : null
}
function parseSignalSetting(key: string, field: SignalField, raw: string): Parsed {
  if (field === 'per-day') return wholeNumber(key, 1)(raw)
  if (raw === 'none') return { value: raw }
  const read = parseRule(raw)
  return 'problem' in read
    ? { problem: `${key} cannot be used: ${read.problem}.` }
    : { value: raw.replace(/\s+/g, ' ') }
}
/** The settings of single angles and of single sources, which have no place in the fixed list. */
export const ownSettings = (config: Config | null | undefined) => [
  ...angleSettings(config),
  ...Object.entries(config ?? {}).flatMap(([key, value]) =>
    signalSetting(key) && ((typeof value === 'string' && value.trim()) || typeof value === 'number')
      ? [{ key, value: String(value) }]
      : [],
  ),
]

/** The settings a person can also keep for every repository, besides branch and approvals. */
export const RUN_SETTINGS: readonly string[] = [
  'guides',
  'run-client',
  'run-model',
  'plan-client',
  'plan-model',
  'build-client',
  'build-model',
  'build-easy-client',
  'build-easy-model',
  'build-hard-client',
  'build-hard-model',
  'escalate',
  'run-review',
  'review-client',
  'review-model',
  'review-angles',
  'review-parallel',
  'review-minimum',
  'review-rounds',
  'reserved-rounds',
  'reserve-client',
  'reserve-model',
  'reserved-limit',
  'reserved-for',
  'review-refute-client',
  'review-refute-model',
  'plan-angles',
  'plan-minimum',
  'plan-rounds',
  'research-angles',
  'research-parallel',
  'research-required',
  'research-client',
  'research-model',
  'verify-research',
  'decision-against',
  'against-client',
  'against-model',
  'workspace',
  'spec-template',
  'prd-template',
  'pr-template',
  'issue-template',
  'signal-template',
  'attribution',
  'signals-action',
  'signals-details',
  'signals-interval',
  'queue-order',
  'queue-priorities',
  'queue-incomplete',
  'queue-states',
  'queue-assigned',
  'queue-authors',
  'queue-signals',
  'queue-goals',
  'factory-interval',
  'factory-parallel',
  'factory-restarts',
  'factory-pause-after',
  'factory-fallback',
  'merge-method',
  'merge-wait',
  'merge-watch',
  'expose-wait',
  'expose-interval',
  'policy-person',
  'policy-rehearsal',
  'notify-about',
  'notify-before',
  'notify-quiet',
  'notify-summary',
  'proof-folder',
  'terminal',
  'turn-env',
  'agent-programs',
]

const REHEARSAL = ['offer', 'require'] as const

/**
 * Every preference a repository can set, with its default (#55): a team changes them with
 * wl config set. Guarantees, such as committing exactly the tree that passed, are never here.
 */
export const SETTINGS = {
  approvals: {
    default: 'spec-and-result' as Approvals,
    help: `one of ${APPROVALS.join(', ')}`,
    parse: (value: string): Parsed =>
      (APPROVALS as readonly string[]).includes(value)
        ? { value }
        : { problem: `approvals must be one of ${APPROVALS.join(', ')}.` },
  },
  branch: {
    default: DEFAULT_BRANCH_PATTERN,
    help: 'a pattern with {slug}, and optionally {type} and {issue}',
    parse: (value: string): Parsed =>
      value.includes('{slug}')
        ? { value }
        : { problem: 'branch must contain {slug}, such as {type}/{issue}-{slug}.' },
  },
  verify: {
    default: 'standard' as Verify,
    help: `one of ${VERIFY.join(', ')}`,
    parse: (value: string): Parsed =>
      (VERIFY as readonly string[]).includes(value)
        ? { value }
        : { problem: `verify must be one of ${VERIFY.join(', ')}.` },
  },
  limit: {
    default: 3,
    help: 'a whole number of attempts, 1 or more',
    parse: (value: string): Parsed =>
      /^[1-9]\d*$/.test(value)
        ? { value: Number(value) }
        : { problem: 'limit must be a whole number of attempts, 1 or more.' },
  },
  'research-budget': {
    // About what a frame of a small project cost in measured trials: enough to read and count,
    // not enough to read everything.
    default: 30000,
    help: 'the output tokens a researched brief may spend, such as 30000 or 30k',
    parse: tokensOf('research-budget', '30000 or 30k'),
  },
  'research-sources': {
    default: '',
    help: 'the sources that a research uses, separated by commas, such as repository,decisions',
    parse: sourceNames('research-sources', 'repository,decisions'),
  },
  'plan-budget': {
    // The target the trials set for a plan, questions included (#266).
    default: 10000,
    help: 'the output tokens a plan may spend, questions included, such as 10000 or 10k',
    parse: tokensOf('plan-budget', '10000 or 10k'),
  },
  'prd-budget': {
    default: 25000,
    help: 'the output tokens a PRD may spend, such as 25000 or 25k',
    parse: tokensOf('prd-budget', '25000 or 25k'),
  },
  'goal-readings': {
    default: 3,
    help: 'how many times a goal reads its number in the same commit, 1 or more; the middle one counts',
    parse: wholeNumber('goal-readings', 1),
  },
  'goal-patience': {
    default: 2,
    help: 'how many attempts in a row without a gain end a goal, 1 or more',
    parse: wholeNumber('goal-patience', 1),
  },
  'goal-files': {
    default: 'none',
    help: 'none, or the files that decide what a goal measures and its command does not name, as comma-separated paths or patterns',
    parse: (value: string): Parsed => {
      const paths = value.split(',').map((path) => path.trim())
      return paths.some((path) => !path || isAbsolute(path) || path.split(/[\\/]/).includes('..'))
        ? {
            problem:
              'goal-files takes comma-separated paths or patterns inside the repository, such as scripts/measure/**.',
          }
        : { value: paths.join(',') }
    },
  },
  chain: {
    default: 'on',
    help: `one of ${CHAIN.join(', ')}`,
    parse: (value: string): Parsed =>
      (CHAIN as readonly string[]).includes(value)
        ? { value }
        : { problem: `chain must be one of ${CHAIN.join(', ')}.` },
  },
  checkpoints: {
    default: 'none',
    help: 'the post-release observation days, such as D+7, D+30, or none',
    parse: (value: string): Parsed => {
      const days = checkpointDays(value)
      return days
        ? { value: days.length ? days.map((day) => `D+${day}`).join(', ') : 'none' }
        : { problem: 'checkpoints takes increasing days, such as D+7, D+30, or none.' }
    },
  },
  site: {
    default: '',
    help: 'the production HTTP or HTTPS origin for rehearsing Success checks',
    parse: (value: string): Parsed => {
      const origin = siteOrigin(value)
      return origin
        ? { value: origin }
        : { problem: 'site needs an HTTP or HTTPS origin, such as https://example.com.' }
    },
  },
  'preview-header': {
    default: 'none',
    help: 'none, or "<Header-Name>:<ENV_VAR>": a header rehearsals send to a protected preview, its value read from that variable',
    parse: (value: string): Parsed =>
      value === 'none' || previewHeader(value)
        ? { value }
        : {
            problem:
              'preview-header takes none or "<Header-Name>:<ENV_VAR>", such as "x-preview-bypass:PREVIEW_SECRET". The secret stays in the environment.',
          },
  },
  'run-client': clientSetting('headless runs'),
  'run-model': modelSetting('headless runs'),
  'plan-client': clientSetting('the plan step of headless runs'),
  'plan-model': modelSetting('the plan step of headless runs'),
  'build-client': clientSetting('the build step of headless runs'),
  'build-model': modelSetting('the build step of headless runs'),
  'build-easy-client': clientSetting('headless builds of easy tasks'),
  'build-easy-model': modelSetting('headless builds of easy tasks'),
  'build-hard-client': clientSetting('headless builds of hard tasks'),
  'build-hard-model': modelSetting('headless builds of hard tasks'),
  escalate: {
    default: 'on',
    help: 'on or off: whether a headless build that fails twice goes on with the model of the next level',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off' ? { value } : { problem: 'escalate must be on or off.' },
  },
  guides: {
    default: '',
    help: 'the guide that each model reads, such as "local/*=short-own,*=payments" (wl guides)',
    parse: (value: string): Parsed => {
      const parsed = parseRules(value)
      return 'problem' in parsed
        ? parsed
        : { value: parsed.rules.map(({ pattern, name }) => `${pattern}=${name}`).join(',') }
    },
  },
  'run-review': {
    default: 'off',
    help: 'on, off or angles: whether another model reviews a headless build before its pull request, in one reading or from several angles',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off' || value === 'angles'
        ? { value }
        : { problem: 'run-review must be on, off or angles.' },
  },
  'review-client': clientSetting('reviews and the check of briefs'),
  'review-model': modelSetting('reviews and the check of briefs'),
  'review-angles': anglesSetting(
    'review-angles',
    DEFAULT_ANGLES,
    `the questions of a review from several angles, separated by commas, from ${ANGLE_NAMES.join(', ')} and your own (wl review angles)`,
  ),
  'review-parallel': {
    default: 4,
    help: `how many angles of a review work at the same time, 1 to ${MAX_ANGLES}`,
    parse: (value: string): Parsed =>
      /^[1-9]$/.test(value) && Number(value) <= MAX_ANGLES
        ? { value: Number(value) }
        : { problem: `review-parallel must be a whole number from 1 to ${MAX_ANGLES}.` },
  },
  'review-minimum': minimumSetting('review-minimum', 'a build is committed'),
  'review-rounds': roundsSetting('review-rounds', DEFAULT_ROUNDS, 'a build'),
  'reserved-rounds': {
    default: 2,
    help: 'how many times a reserved check sends a change back before the build stops for the person',
    parse: wholeNumber('reserved-rounds', 1),
  },
  'reserve-client': clientSetting('writing the checks that a builder does not see'),
  'reserve-model': modelSetting('writing the checks that a builder does not see'),
  'reserved-limit': {
    default: 3,
    help: 'how many reserved checks a model writes for a change at most, 1 to 10',
    parse: (raw: string): Parsed => {
      const value = Number(raw)
      return Number.isInteger(value) && value >= 1 && value <= 10
        ? { value }
        : { problem: 'reserved-limit must be a whole number, 1 to 10.' }
    },
  },
  'reserved-for': {
    default: LEVELS.join(','),
    help: `the difficulties of a task that get reserved checks from a model, separated by commas, from ${LEVELS.join(', ')}`,
    parse: (raw: string): Parsed => {
      const names = raw.split(',').map((name) => name.trim())
      return names.every(isLevel)
        ? { value: LEVELS.filter((level) => names.includes(level)).join(',') }
        : { problem: `reserved-for takes some of ${LEVELS.join(', ')}, separated by commas.` }
    },
  },
  'plan-angles': anglesSetting(
    'plan-angles',
    DEFAULT_PLAN_ANGLES,
    `the questions of the review of a plan, separated by commas, from ${PLAN_ANGLE_NAMES.join(', ')} and your own (wl review angles --plan)`,
  ),
  'plan-minimum': minimumSetting('plan-minimum', 'the spec of a change is approved'),
  'plan-rounds': roundsSetting('plan-rounds', DEFAULT_PLAN_ROUNDS, 'a spec'),
  'decision-against': {
    default: 'off',
    help: 'on or off: whether another reader writes the best case against a decision, before the person takes it on a framed problem or a released change',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off'
        ? { value }
        : { problem: 'decision-against must be on or off.' },
  },
  'against-client': clientSetting('the case against a decision'),
  'against-model': modelSetting('the case against a decision'),
  'review-refute-client': clientSetting('the second look at the findings of a review'),
  'review-refute-model': modelSetting('the second look at the findings of a review'),
  'verify-research': {
    default: 'off',
    help: 'on or off: whether a finished brief asks for a check of its sources by the reviewer',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off'
        ? { value }
        : { problem: 'verify-research must be on or off.' },
  },
  'research-angles': {
    default: 'off',
    help: 'on or off: whether a research asks each source with a reader of its own, at the same time',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off'
        ? { value }
        : { problem: 'research-angles must be on or off.' },
  },
  'research-parallel': {
    default: MAX_RESEARCH_ANGLES,
    help: `how many readers of a research work at the same time, 1 to ${MAX_RESEARCH_ANGLES}`,
    parse: (value: string): Parsed =>
      /^[1-9]$/.test(value) && Number(value) <= MAX_RESEARCH_ANGLES
        ? { value: Number(value) }
        : { problem: `research-parallel must be a whole number from 1 to ${MAX_RESEARCH_ANGLES}.` },
  },
  'research-required': {
    default: '',
    help: 'the sources without which a brief is not finished, separated by commas, such as usage,decisions',
    parse: sourceNames('research-required', 'usage,decisions'),
  },
  'research-client': clientSetting('the readers of a research'),
  'research-model': modelSetting('the readers of a research'),
  worktrees: {
    default: 'on',
    help: `one of ${WORKTREES.join(', ')}`,
    parse: (value: string): Parsed =>
      (WORKTREES as readonly string[]).includes(value)
        ? { value }
        : { problem: `worktrees must be one of ${WORKTREES.join(', ')}.` },
  },
  workspace: {
    default: 'user',
    help: 'user or repository: whether specs and build checkouts live in ~/.wholeloop/projects/ or in .wholeloop/',
    parse: (value: string): Parsed =>
      (WORKSPACES as readonly string[]).includes(value)
        ? { value }
        : { problem: `workspace must be one of ${WORKSPACES.join(', ')}.` },
  },
  'spec-template': templateSetting('specs', 'built-in'),
  'prd-template': templateSetting('PRDs', 'built-in'),
  'pr-template': templateSetting('pull requests', 'detect'),
  'issue-template': templateSetting('published issues', 'built-in'),
  'signal-template': templateSetting('the tasks of signals', 'built-in'),
  attribution: {
    default: 'drop',
    help: 'drop or keep: whether commits name the co-authors that the reason of a build adds',
    parse: (value: string): Parsed =>
      value === 'drop' || value === 'keep'
        ? { value }
        : { problem: 'attribution must be drop or keep.' },
  },
  'signals-action': {
    default: 'list' as SignalsAction,
    help: `what happens with a signal that deserves a task: ${SIGNALS_ACTIONS.join(', ')}; propose prepares it for you to send, and create sends it`,
    parse: (value: string): Parsed =>
      SIGNALS_ACTIONS.some((known) => known === value)
        ? { value }
        : { problem: `signals-action must be one of ${SIGNALS_ACTIONS.join(', ')}.` },
  },
  'signals-details': {
    default: 'off',
    help: 'on or off: whether the task of a signal has its details, which can hold private data',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off'
        ? { value }
        : { problem: 'signals-details must be on or off.' },
  },
  'signals-interval': {
    default: 15,
    help: 'the minutes between two readings of a source of signals by the factory',
    parse: wholeNumber('signals-interval', 1),
  },
  'queue-order': {
    default: 'source',
    help: `what decides which queued task goes first: source for the order of the queue, or some of ${QUEUE_ORDER.slice(1).join(', ')}, separated by commas`,
    parse: (value: string): Parsed => {
      const order = parseOrder(value)
      return order
        ? { value: order.join(',') }
        : {
            problem:
              'queue-order takes source alone, or priority, position and oldest once each, such as priority,oldest.',
          }
    },
  },
  'queue-priorities': {
    default: DEFAULT_PRIORITIES,
    help: 'the names of the priorities in your tracker, the highest first, separated by commas',
    parse: (value: string): Parsed => {
      const names = value.split(',').map((name) => name.trim())
      return names.every(Boolean) &&
        new Set(names.map((name) => name.toLowerCase())).size === names.length
        ? { value: names.join(',') }
        : {
            problem: `queue-priorities needs different names separated by commas, such as ${DEFAULT_PRIORITIES}.`,
          }
    },
  },
  'queue-incomplete': {
    default: 'ask' as Incomplete,
    help: `what happens with a queued task without acceptance criteria: ${INCOMPLETE.join(', ')}; propose lets wl suggest them`,
    parse: (value: string): Parsed =>
      INCOMPLETE.some((known) => known === value)
        ? { value }
        : { problem: `queue-incomplete must be one of ${INCOMPLETE.join(', ')}.` },
  },
  'queue-states': {
    default: 'none',
    help: `none, or what your board calls each state, as in review=In review, separated by commas; the states are ${QUEUE_STATES.join(', ')}`,
    parse: (value: string): Parsed => {
      const names = parseStates(value)
      return names
        ? {
            value:
              Object.entries(names)
                .map((pair) => pair.join('='))
                .join(',') || 'none',
          }
        : {
            problem: `queue-states needs none, or a name for each state as in review=In review, separated by commas. The states are ${QUEUE_STATES.join(', ')}.`,
          }
    },
  },
  'queue-assigned': {
    default: 'skip' as (typeof ASSIGNED)[number],
    help: 'skip or take: whether the factory leaves a queued task that has somebody assigned',
    parse: (value: string): Parsed =>
      ASSIGNED.some((known) => known === value)
        ? { value }
        : { problem: `queue-assigned must be one of ${ASSIGNED.join(', ')}.` },
  },
  'queue-authors': {
    default: 'writers',
    help: 'whose tasks the factory starts with nobody there: writers, which are the accounts that can write to the repository, names of accounts separated by commas, or anyone; every layer counts, so nobody can take away what the repository asks for',
    parse: (value: string): Parsed => {
      const names = value.split(',').map((name) => name.trim())
      return names.some((name) => !name) ||
        (names.length > 1 && names.some((name) => ['writers', 'anyone'].includes(name)))
        ? { problem: 'queue-authors takes writers, anyone, or names of accounts.' }
        : { value: [...new Set(names)].join(',') }
    },
  },
  'queue-signals': {
    default: 'after',
    help: `when the factory starts the corrections of signals: ${QUEUE_SIGNALS.join(', ')}; urgent puts before the queue only what the rule signals.<source>.urgent chooses`,
    parse: (value: string): Parsed =>
      QUEUE_SIGNALS.some((known) => known === value)
        ? { value }
        : { problem: `queue-signals must be one of ${QUEUE_SIGNALS.join(', ')}.` },
  },
  'queue-goals': {
    default: 'after',
    help: 'after or before: whether the factory works for a granted goal after the queue or before it',
    parse: (value: string): Parsed =>
      value === 'after' || value === 'before'
        ? { value }
        : { problem: 'queue-goals must be after or before.' },
  },
  'factory-interval': {
    default: 5,
    help: 'the minutes between two looks of wl factory --watch at the queue, up to 1440',
    parse: (raw: string): Parsed => {
      const value = Number(raw)
      return value > 0 && value <= 1440
        ? { value }
        : { problem: 'factory-interval must be a number of minutes, more than 0 and up to 1440.' }
    },
  },
  'factory-parallel': {
    default: 1,
    help: 'how many tasks the factory works on at the same time, never more than the runs of the policy',
    parse: wholeNumber('factory-parallel', 1),
  },
  'factory-restarts': {
    default: 5,
    help: 'how many times in a row the factory service starts again after an error, before it gives up and tells you',
    parse: wholeNumber('factory-restarts', 0),
  },
  'factory-pause-after': {
    default: 3 as number | 'off',
    help: 'how many tasks in a row can stop for the same cause before the factory takes nothing new and asks you, or off',
    parse: (raw: string): Parsed =>
      raw === 'off' ? { value: raw } : wholeNumber('factory-pause-after', 2)(raw),
  },
  'factory-fallback': {
    default: '',
    help: 'the clients that a new task uses while the one of your settings has no sign-in or reached its limit, in order and separated by commas, each one with its model after a colon if you want',
    parse: (value: string): Parsed => {
      const given = value.split(',').map((entry) => entry.trim())
      return given.every((entry) => /^[a-z][a-z0-9-]*(?::\S+)?$/.test(entry))
        ? { value: given.join(',') }
        : {
            problem:
              'factory-fallback needs client ids separated by commas, each one with its model after a colon if you want.',
          }
    },
  },
  'merge-method': {
    default: 'detect',
    help: `how a policy merges a pull request: detect, which asks the code host, or ${MERGE_METHODS.join(', ')}`,
    parse: (value: string): Parsed =>
      value === 'detect' || MERGE_METHODS.some((known) => known === value)
        ? { value }
        : { problem: `merge-method must be detect or one of ${MERGE_METHODS.join(', ')}.` },
  },
  'merge-wait': {
    default: 60,
    help: 'the minutes that the pipeline of the default branch can take after a merge of the policy, before you are told',
    parse: wholeNumber('merge-wait', 1),
  },
  'merge-watch': {
    default: 60,
    help: 'the minutes that a merge of the policy is still looked at after the checks of the default branch passed, because a host can list another one later, or 0',
    parse: wholeNumber('merge-watch', 0),
  },
  'expose-wait': {
    default: 24,
    help: 'the hours that each step of a rollout lasts at least when a policy takes them, which a grant keeps as they were',
    parse: wholeNumber('expose-wait', 1),
  },
  'expose-interval': {
    default: 15,
    help: 'the minutes between two readings of a rollout that a policy follows',
    parse: wholeNumber('expose-interval', 1),
  },
  'policy-person': {
    default: 'none',
    help: `none, or the decisions that stay with a person whatever a policy says, separated by commas, from ${LATER_POINTS.join(', ')}`,
    parse: (value: string): Parsed => {
      const given = value.split(',').map((point) => point.trim())
      return value === 'none' || given.every((point) => LATER_POINTS.some((one) => one === point))
        ? { value: [...new Set(given)].join(',') }
        : { problem: `policy-person needs names from ${LATER_POINTS.join(', ')}, or none.` }
    },
  },
  'policy-rehearsal': {
    default: 'offer' as (typeof REHEARSAL)[number],
    help: 'offer or require: whether a grant that goes further than a draft first needs a good trial of it (wl policy rehearse)',
    parse: (value: string): Parsed =>
      REHEARSAL.some((known) => known === value)
        ? { value }
        : { problem: `policy-rehearsal must be one of ${REHEARSAL.join(', ')}.` },
  },
  'proof-folder': {
    default: 'none',
    help: 'none, or the folder for the proof of each change that a policy finished: an absolute path, or one that starts with ~/',
    parse: (value: string): Parsed =>
      value === 'none' || isAbsolute(value) || /^~\/./.test(value)
        ? { value }
        : { problem: 'proof-folder must be none, an absolute path or one that starts with ~/.' },
  },
  'notify-about': {
    default: 'parked,policy,paused,goal',
    help: `what notify.person hears, separated by commas, from ${NOTICE_KINDS.join(', ')}, or none`,
    parse: (value: string): Parsed => {
      const given = value.split(',').map((kind) => kind.trim())
      return value === 'none' ||
        given.every((kind) => (NOTICE_KINDS as readonly string[]).includes(kind))
        ? { value: [...new Set(given)].join(',') }
        : { problem: `notify-about needs names from ${NOTICE_KINDS.join(', ')}, or none.` }
    },
  },
  'notify-before': {
    default: 24,
    help: 'how many hours before its end you hear that the policy ends',
    parse: wholeNumber('notify-before', 1),
  },
  'notify-quiet': {
    default: 'none',
    help: 'the hours in which nothing is sent, as in 22:00-08:00 in the time of this machine, or none. What waited comes after them in one message',
    parse: (value: string): Parsed =>
      value === 'none' || quietHours(value)
        ? { value: value.replaceAll(' ', '') }
        : { problem: 'notify-quiet needs two different times, as in 22:00-08:00, or none.' },
  },
  'notify-summary': {
    default: 'day',
    help: 'day or week: how often the summary comes, when notify-about names it',
    parse: (value: string): Parsed =>
      value === 'day' || value === 'week'
        ? { value }
        : { problem: 'notify-summary must be day or week.' },
  },
  terminal: {
    default: 'rich',
    help: 'rich or plain: whether your own terminal shows colour, progress and lines of its width',
    parse: (value: string): Parsed =>
      value === 'rich' || value === 'plain'
        ? { value }
        : { problem: 'terminal must be rich or plain.' },
  },
  'agent-programs': {
    default: 'none',
    help: 'none, or the names of other programs whose commands are never yours, separated by commas, as ps shows them; the clients that wl knows are always among them',
    parse: (value: string): Parsed => {
      const names = value.split(',').map((name) => name.trim())
      return names.some((name) => !name || /[/\s]/.test(name))
        ? { problem: 'agent-programs takes none or names of programs without their folder.' }
        : { value: [...new Set(names)].join(',') }
    },
  },
  setup: {
    default: 'detect',
    help: 'detect, none, or the command that installs what the checks need in a new worktree',
    parse: (value: string): Parsed =>
      value ? { value } : { problem: 'setup needs a command, detect or none.' },
  },
  format: {
    default: 'detect',
    help: 'detect, none, or the command that formats the files before wl check --for runs the checks',
    parse: (value: string): Parsed =>
      value.trim()
        ? { value: value.trim() }
        : { problem: 'format needs a command, detect or none.' },
  },
  'worktree-links': {
    default: 'none',
    help: 'none, or the ignored paths to link into a new worktree, separated by spaces',
    parse: (value: string): Parsed => {
      if (value === 'none') return { value }
      const paths = value.split(/\s+/).filter(Boolean)
      // Only paths inside the repository: a link must never reach out of it.
      const bad = paths.find((path) => isAbsolute(path) || path.split(/[\\/]/).includes('..'))
      if (!paths.length || bad)
        return {
          problem: `worktree-links takes none or paths inside the repository${bad ? `, not ${bad}` : ''}.`,
        }
      return { value: paths.join(' ') }
    },
  },
  'turn-env': {
    default: 'none',
    help: 'none, or the names of the variables that a turn without you and its checks also receive, separated by commas',
    parse: (value: string): Parsed => {
      if (value === 'none') return { value }
      const names = value.split(',').map((name) => name.trim())
      const bad = names.find((name) => !VARIABLE.test(name))
      return bad === undefined
        ? { value: names.join(',') }
        : {
            problem: `turn-env takes none or names of variables such as DATABASE_URL,STORYBOOK_*${bad.includes('=') ? ', without their values' : `, not ${bad || 'an empty one'}`}.`,
          }
    },
  },
  'check-files': {
    default: 'none',
    help: 'none, or the files that decide whether a change passes and that no command of a check names, as comma-separated paths or patterns',
    parse: (value: string): Parsed => {
      const paths = value.split(',').map((path) => path.trim())
      return paths.some((path) => !path || isAbsolute(path) || path.split(/[\\/]/).includes('..'))
        ? {
            problem:
              'check-files takes comma-separated paths or patterns inside the repository, such as ci/**.',
          }
        : { value: paths.join(',') }
    },
  },
  'rewritten-files': {
    default: 'none',
    help: 'none, or the files that a check writes differently each time, as comma-separated paths or patterns; a change in them does not run the checks again',
    parse: (value: string): Parsed => {
      const paths = value.split(',').map((path) => path.trim())
      return paths.some((path) => !path || isAbsolute(path) || path.split(/[\\/]/).includes('..'))
        ? {
            problem:
              'rewritten-files takes comma-separated paths or patterns inside the repository, such as reports/**.',
          }
        : { value: paths.join(',') }
    },
  },
  'test-paths': {
    default: DEFAULT_TEST_PATHS,
    help: 'none, or comma-separated repository-relative test file glob patterns',
    parse: (value: string): Parsed => {
      const patterns = value.split(',').map((pattern) => pattern.trim())
      if (
        patterns.some(
          (pattern) => !pattern || isAbsolute(pattern) || pattern.split(/[\\/]/).includes('..'),
        )
      )
        return { problem: 'test-paths needs comma-separated glob patterns inside the repository.' }
      return { value: patterns.join(',') }
    },
  },
  'test-report': {
    default: 'none',
    help: 'none, or the files where the checks write a report in the JUnit format, separated by commas; they can be glob patterns',
    parse: (value: string): Parsed => {
      const files = value.split(',').map((file) => file.trim())
      return files.some((file) => !file || isAbsolute(file) || file.split(/[\\/]/).includes('..'))
        ? { problem: 'test-report needs files inside the repository, separated by commas.' }
        : { value: files.join(',') }
    },
  },
  'test-format': {
    default: 'detect',
    help: 'detect, or how a line of the checks says that a test passed or failed, as in passed=DONE {name} in {any};failed=BROKEN {name}',
    parse: (value: string): Parsed => {
      if (value === 'detect') return { value }
      const lines = testLines(value)
      return 'problem' in lines ? lines : { value }
    },
  },
  host: {
    default: 'github',
    help: 'github or gitlab, overriding the origin remote',
    parse: (value: string): Parsed =>
      value === 'github' || value === 'gitlab'
        ? { value }
        : { problem: 'host must be github or gitlab.' },
  },
  // The app an attempt starts for criteria checked by app command (#411). Empty means none.
  'app-start': {
    default: '',
    help: 'the command that serves the app on $PORT for app criteria',
    parse: (value: string): Parsed =>
      value.trim()
        ? { value: value.trim() }
        : {
            problem: 'app-start needs the command that serves the app on $PORT.',
          },
  },
  'app-ready': {
    default: '/',
    help: 'what answers once the app is ready: paths, or loopback URLs for other services, separated by spaces',
    parse: (value: string): Parsed => {
      const entries = value.split(/\s+/).filter(Boolean)
      const bad = entries.find((entry) => !readyEntry(entry))
      return entries.length && !bad
        ? { value: entries.join(' ') }
        : {
            problem: `app-ready takes paths such as /health, or loopback URLs such as http://127.0.0.1:4000/health${bad ? `, not ${bad}` : ''}.`,
          }
    },
  },
  'app-timeout': {
    default: 60,
    help: 'the seconds to wait for app-ready, 1 to 600',
    parse: (value: string): Parsed =>
      /^[1-9]\d*$/.test(value) && Number(value) <= 600
        ? { value: Number(value) }
        : { problem: 'app-timeout must be a whole number of seconds from 1 to 600.' },
  },
  'test-sensitivity': {
    default: 'required' as TestSensitivity,
    help: `one of ${TEST_SENSITIVITY.join(', ')}`,
    parse: (value: string): Parsed =>
      (TEST_SENSITIVITY as readonly string[]).includes(value)
        ? { value }
        : { problem: `test-sensitivity must be one of ${TEST_SENSITIVITY.join(', ')}.` },
  },
} as const
export type SettingKey = keyof typeof SETTINGS
export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[]

/** The settings under the moment when each one matters, for wl config show --all (#487). */
export const SETTING_MOMENTS: readonly { title: string; keys: readonly SettingKey[] }[] = [
  {
    title: 'Queue',
    keys: [
      'queue-order',
      'queue-priorities',
      'queue-incomplete',
      'queue-states',
      'queue-assigned',
      'queue-authors',
      'queue-signals',
      'queue-goals',
    ],
  },
  {
    title: 'Signals',
    keys: ['signals-action', 'signals-details', 'signals-interval', 'signal-template'],
  },
  {
    title: 'Factory',
    keys: [
      'factory-interval',
      'factory-parallel',
      'factory-restarts',
      'factory-pause-after',
      'factory-fallback',
      'merge-method',
      'merge-wait',
      'merge-watch',
      'expose-wait',
      'expose-interval',
      'policy-person',
      'policy-rehearsal',
      'agent-programs',
      'notify-about',
      'notify-before',
      'notify-quiet',
      'notify-summary',
    ],
  },
  {
    title: 'Plan',
    keys: [
      'approvals',
      'branch',
      'verify',
      'guides',
      'research-budget',
      'research-sources',
      'research-angles',
      'research-parallel',
      'research-required',
      'research-client',
      'research-model',
      'plan-budget',
      'prd-budget',
      'verify-research',
      'plan-angles',
      'plan-minimum',
      'plan-rounds',
      'spec-template',
      'prd-template',
      'issue-template',
      'run-client',
      'run-model',
      'plan-client',
      'plan-model',
    ],
  },
  { title: 'Goals', keys: ['goal-readings', 'goal-patience', 'goal-files'] },
  {
    title: 'Build',
    keys: [
      'chain',
      'limit',
      'build-client',
      'build-model',
      'build-easy-client',
      'build-easy-model',
      'build-hard-client',
      'build-hard-model',
      'escalate',
      'worktrees',
      'worktree-links',
      'setup',
      'format',
      'turn-env',
      'check-files',
      'rewritten-files',
      'test-paths',
      'test-report',
      'test-format',
      'test-sensitivity',
      'app-start',
      'app-ready',
      'app-timeout',
      'attribution',
    ],
  },
  {
    title: 'Review',
    keys: [
      'run-review',
      'review-client',
      'review-model',
      'review-angles',
      'review-parallel',
      'review-minimum',
      'review-rounds',
      'reserved-rounds',
      'reserve-client',
      'reserve-model',
      'reserved-limit',
      'reserved-for',
      'review-refute-client',
      'review-refute-model',
      'pr-template',
      'host',
    ],
  },
  {
    title: 'Release',
    keys: [
      'site',
      'preview-header',
      'checkpoints',
      'decision-against',
      'against-client',
      'against-model',
    ],
  },
  {
    title: 'Where things live and how they look',
    keys: ['workspace', 'proof-folder', 'terminal'],
  },
]

/** The config with one setting changed, or the reason it cannot be. Pure. */
export function withSetting(
  config: Config | null,
  key: string,
  raw: string,
): { config: Config } | { problem: string; meant?: true } {
  const own = angleSetting(key)
  if (own) {
    const parsed = SETTINGS[`review-${own.field}`].parse(raw.trim())
    return 'problem' in parsed ? parsed : { config: { ...config, [key]: parsed.value } }
  }
  const signal = signalSetting(key)
  if (signal) {
    const parsed = parseSignalSetting(key, signal.field, raw.trim())
    return 'problem' in parsed ? parsed : { config: { ...config, [key]: parsed.value } }
  }
  if (!(SETTING_KEYS as string[]).includes(key)) {
    const meant = didYouMean(key, SETTING_KEYS)
    return {
      problem: `Unknown setting ${key}. ${meant ?? `The settings are ${SETTING_KEYS.join(', ')}.`}`,
      ...(meant ? { meant: true } : {}),
    }
  }
  const parsed = SETTINGS[key as SettingKey].parse(raw.trim())
  if ('problem' in parsed) return { problem: parsed.problem }
  return { config: { ...config, [key]: parsed.value } }
}

/** Each setting's value and whether it comes from the file or the default. */
export function settingValues(
  config: Config | null,
): { key: SettingKey; value: string | number; source: 'file' | 'default' }[] {
  return SETTING_KEYS.map((key) => {
    const stored = config?.[key]
    const valid =
      (typeof stored === 'string' || typeof stored === 'number') &&
      !('problem' in SETTINGS[key].parse(String(stored)))
    return valid
      ? { key, value: stored, source: 'file' as const }
      : { key, value: SETTINGS[key].default, source: 'default' as const }
  })
}

// App criteria run on the person's machine, so readiness may only probe this machine.
function readyEntry(entry: string): boolean {
  if (entry.startsWith('/')) return !entry.startsWith('//')
  try {
    const url = new URL(entry)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    )
  } catch {
    return false
  }
}

export interface AppSettings {
  start: string
  /** Paths under the app's address, or loopback URLs of other services. */
  ready: string[]
  timeoutMs: number
}

/** How the repository starts its app for app criteria, or null when it declares none (#411). */
export function appSettings(config: Config | null): AppSettings | null {
  const values = settingValues(config)
  const value = (key: SettingKey) => values.find((setting) => setting.key === key)?.value
  const start = String(value('app-start') ?? '')
  if (!start) return null
  return {
    start,
    ready: String(value('app-ready')).split(' '),
    timeoutMs: Number(value('app-timeout')) * 1000,
  }
}

/** The approvals level a repository set, or the default. */
export function approvalsLevel(config: Config | null): Approvals {
  return settingValues(config).find((setting) => setting.key === 'approvals')?.value as Approvals
}

/** How far the agent verifies beyond wl, as the repository set it, or the default. */
export function verifyLevel(config: Config | null): Verify {
  return settingValues(config).find((setting) => setting.key === 'verify')?.value as Verify
}

/** The files that are tests: the ones of the setting, or the usual names with the ones of the conventions. */
export function testPaths(config: Config | null, conventions: readonly string[] = []): string[] {
  if (config?.['test-paths'] === undefined)
    return [...DEFAULT_TEST_PATHS.split(','), ...conventions]
  const value = String(settingValues(config).find((setting) => setting.key === 'test-paths')?.value)
  return value === 'none' ? [] : value.split(',')
}

/** The files that a check writes differently each time, so that a change in them says nothing. */
export function rewrittenFiles(config: Config | null): string[] {
  const value = String(
    settingValues(config).find((setting) => setting.key === 'rewritten-files')?.value,
  )
  return value === 'none' ? [] : value.split(',')
}

export function testSensitivity(config: Config | null): TestSensitivity {
  return settingValues(config).find((setting) => setting.key === 'test-sensitivity')
    ?.value as TestSensitivity
}

/**
 * Whether steps chain up to the next decision point (#140). A broken config reads as the default:
 * wl check reports it, and the decision points themselves never move.
 */
export function chainOn(root: string): boolean {
  try {
    return (
      settingValues(readConfig(root)).find((setting) => setting.key === 'chain')?.value === 'on'
    )
  } catch {
    return SETTINGS.chain.default === 'on'
  }
}

/**
 * Whether a new build runs in its own worktree (#156). Off keeps the person's checkout as the
 * build's, for repositories where a second checkout does not work.
 */
export function worktreesOn(config: Config | null): boolean {
  return settingValues(config).find((setting) => setting.key === 'worktrees')?.value === 'on'
}

export interface Setup {
  command: string
  /** declared in the config, or the files that say it. */
  source: 'declared' | string
  /** Each command with its file, when a project with several languages needs more than one. */
  steps?: FoundCommand[]
}

/**
 * The command that prepares a new worktree for the checks (#158): the one the repository
 * declared, or the one that its conventions say for its lockfile (#641), or none.
 */
export function setupCommand(config: Config | null, root: string | null): Setup | null {
  const value = String(settingValues(config).find((setting) => setting.key === 'setup')?.value)
  if (value === 'none') return null
  if (value !== 'detect') return { command: value, source: 'declared' }
  const steps = root === null ? [] : conventionsIn(root).prepare
  return steps.length
    ? {
        command: steps.map(({ command }) => command).join(' && '),
        source: steps.map(({ file }) => file).join(', '),
        steps,
      }
    : null
}

/** The ignored paths the repository links into each new worktree, such as .env (#158). */
export function worktreeLinks(config: Config | null): string[] {
  const value = String(
    settingValues(config).find((setting) => setting.key === 'worktree-links')?.value,
  )
  return value === 'none' ? [] : value.split(' ')
}

/** The default number of attempts a repository set, or null for wl's own default. */
export function attemptLimit(config: Config | null): number | null {
  const limit = settingValues(config).find((setting) => setting.key === 'limit')
  return limit?.source === 'file' ? Number(limit.value) : null
}

/** The branch pattern a project sets in its config, if any (#29). */
export function branchPattern(config: Config | null): string | null {
  return typeof config?.branch === 'string' && config.branch ? config.branch : null
}

/** The workspace the settings ask for. The variable decides for one command, such as in CI. */
export function workspaceSetting(root: string | null): (typeof WORKSPACES)[number] {
  const read = (config: () => Config | null) => {
    try {
      return config()?.workspace
    } catch {
      return undefined
    }
  }
  const env = locationEnv()
  const given = [
    () => env.WHOLELOOP_WORKSPACE ?? process.env.WHOLELOOP_WORKSPACE,
    () => read(() => (root ? readConfig(root) : null)),
    () => read(() => readUserConfig(storeRoot(env))),
  ]
  for (const value of given) {
    const found = WORKSPACES.find((workspace) => workspace === value())
    if (found) return found
  }
  return SETTINGS.workspace.default
}

/** Whether wl config writes the repository's own file or the person's settings for it (#463). */
export type ConfigTarget = 'shared' | 'project'

/**
 * A shared file that exists keeps receiving the settings, or a team's would split in two without
 * anyone noticing. The workspace itself never creates that file: it says where one person works.
 */
export const configTarget = (root: string, shared = false, key?: string): ConfigTarget =>
  shared ||
  existsSync(configFile(root)) ||
  (key !== 'workspace' && workspaceSetting(root) === 'repository')
    ? 'shared'
    : 'project'

export const readTarget = (root: string, target: ConfigTarget): Config | null =>
  target === 'shared' ? readSharedConfig(root) : readProjectConfig(root)

export function writeTarget(root: string, target: ConfigTarget, config: Config): void {
  if (target === 'shared') writeConfig(root, config)
  else writeRepositoryState(storeRoot(locationEnv()), 'settings', mainRoot(root) ?? root, config)
}

/** Whether the repository's file is only in this checkout, so nobody else has it yet. */
export function unsharedConfig(root: string): boolean {
  if (!existsSync(configFile(root))) return false
  try {
    git(root, ['ls-files', '--error-unmatch', '--', CONFIG_PATH])
    return false
  } catch {
    return true
  }
}

export const targetName = (target: ConfigTarget): string =>
  target === 'shared' ? CONFIG_PATH : PROJECT_CONFIG

function writeConfig(root: string, config: Config): void {
  const file = configFile(root)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`)
}

/** What a change could loosen for its own review, so a review reads it from the base (#522). */
export const reviewKeys = (config: Config | null): Config =>
  Object.fromEntries(Object.entries(config ?? {}).filter(([key]) => /^review[-.]/.test(key)))

/** The shared settings as a commit has them. One that cannot be read there chose nothing. */
export function sharedConfigAt(root: string, commit: string): Config | null {
  try {
    const parsed: unknown = JSON.parse(fileAt(root, commit, CONFIG_PATH) ?? 'null')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Config)
      : null
  } catch {
    return null
  }
}

/** The valid value of one setting in one file, or nothing when that file does not decide it. */
export const settingIn = (config: Config | null, key: SettingKey) => {
  const found = settingValues(config).find((setting) => setting.key === key)
  return found?.source === 'file' ? found.value : undefined
}

/** What is about the person and not about a repository, so no repository or team can set it. */
const PERSONAL = ['terminal', 'agent-programs'] as const
export const isPersonal = (key: string): key is (typeof PERSONAL)[number] =>
  (PERSONAL as readonly string[]).includes(key)

export interface ReviewLayers {
  shared: Config | null
  project: Config | null
  user: Config | null
}
/**
 * The questions of a review and how many of them work at once. A list that the repository shares is
 * the least that anybody asks: a person adds to it and cannot leave one out.
 */
export function reviewSettings(
  { shared, project, user }: ReviewLayers,
  names?: readonly string[],
  kind: Reviewed = 'review',
): { angles: string[]; floor: string[]; parallel: number } {
  const setting = `${kind}-angles` as const
  const chosen = (layers: (Config | null)[], key: typeof setting | 'review-parallel') =>
    layers
      .map((layer) => settingValues(layer).find((setting) => setting.key === key))
      .find((setting) => setting?.source === 'file')?.value
  const list = (value: string | number | undefined) =>
    value ? String(value).split(',') : undefined
  const floor = list(chosen([shared], setting)) ?? []
  const own = names ?? list(chosen([project, user], setting))
  return {
    angles: [
      ...new Set([
        ...floor,
        ...(own ?? (floor.length ? [] : SETTINGS[setting].default.split(','))),
      ]),
    ],
    floor,
    parallel: Number(
      chosen([shared, project, user], 'review-parallel') ?? SETTINGS['review-parallel'].default,
    ),
  }
}
