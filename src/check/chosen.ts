// What a repository chose, as the steps ask for it: each function reads its settings and gives their value
// or the default.
import { outputTokens } from '../cost/budget.js'
import type { Reviewed } from '../review/angle-files.js'
import { type Config, readConfig } from './config.js'
import { conventionsIn, type FoundCommand } from './conventions.js'
import { DEFAULT_TEST_PATHS, type TestSensitivity } from './settings/checks.js'
import type { Approvals, Verify } from './settings/work.js'
import { SETTINGS, type SettingKey, settingIn, settingValues } from './settings.js'

type Budget = 'research-budget' | 'plan-budget' | 'prd-budget'

function tokenSetting(config: Config | null, key: Budget): number {
  const value = settingValues(config).find((setting) => setting.key === key)?.value
  return typeof value === 'number'
    ? value
    : (outputTokens(String(value ?? '')) ?? SETTINGS[key].default)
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
export const researchBudget = (config: Config | null) => tokenSetting(config, 'research-budget')

/** The plan budget this repository sets, or the default (#266). */
export const planBudget = (config: Config | null) => tokenSetting(config, 'plan-budget')

export const prdBudget = (config: Config | null) => tokenSetting(config, 'prd-budget')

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
