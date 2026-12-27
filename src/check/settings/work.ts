// The settings of the work itself: who approves, how much it can spend and what a goal needs.

import { isAbsolute } from 'node:path'
import { outputTokens } from '../../cost/budget.js'
import { checkpointDays } from '../../plan/checkpoint-days.js'
import { DEFAULT_BRANCH_PATTERN } from '../../plan/naming.js'
import { webUrl } from '../../shared/web-url.js'
import { type Parsed, type Setting, sourceNames, wholeNumber } from './setting.js'

/** How much the person approves along the loop (#55). */
export const APPROVALS = ['spec-and-result', 'spec', 'none'] as const

export type Approvals = (typeof APPROVALS)[number]

/** Whether the loop goes on by itself between decision points (#140). */
const CHAIN = ['on', 'off'] as const

/** How far the agent verifies beyond what wl records (#72). */
const VERIFY = ['criteria', 'standard', 'thorough'] as const

export type Verify = (typeof VERIFY)[number]

/**
 * A header a rehearsal sends to a protected preview (#245). The setting names the variable that
 * holds its value, so the secret never enters the configuration, a command line or the record.
 */
export function previewHeader(value: unknown): { name: string; variable: string } | null {
  const match =
    typeof value === 'string' ? /^([A-Za-z0-9-]+):([A-Za-z_][A-Za-z0-9_]*)$/.exec(value) : null
  return match?.[1] && match[2] ? { name: match[1].toLowerCase(), variable: match[2] } : null
}

const tokensOf =
  (key: string, example: string) =>
  (value: string): Parsed => {
    const tokens = outputTokens(value)
    return tokens
      ? { value: tokens }
      : { problem: `${key} must be a whole number of output tokens, such as ${example}.` }
  }

/**
 * The address of a site when it is only that, or null. A path or a query would end up in the middle
 * of every address that is made from it.
 */
export function siteOrigin(value: unknown): string | null {
  const url = typeof value === 'string' ? webUrl(value) : null
  return url && url.pathname === '/' && !url.search && !url.hash ? url.origin : null
}

export const workSettings = {
  approvals: {
    when: 'Plan',
    who: 'repository',
    default: 'spec-and-result' as Approvals,
    help: `one of ${APPROVALS.join(', ')}`,
    parse: (value: string): Parsed =>
      (APPROVALS as readonly string[]).includes(value)
        ? { value }
        : { problem: `approvals must be one of ${APPROVALS.join(', ')}.` },
  },
  branch: {
    when: 'Plan',
    who: 'repository',
    default: DEFAULT_BRANCH_PATTERN,
    help: 'a pattern with {slug}, and optionally {type} and {issue}',
    parse: (value: string): Parsed =>
      value.includes('{slug}')
        ? { value }
        : { problem: 'branch must contain {slug}, such as {type}/{issue}-{slug}.' },
  },
  verify: {
    when: 'Plan',
    who: 'repository',
    default: 'standard' as Verify,
    help: `one of ${VERIFY.join(', ')}`,
    parse: (value: string): Parsed =>
      (VERIFY as readonly string[]).includes(value)
        ? { value }
        : { problem: `verify must be one of ${VERIFY.join(', ')}.` },
  },
  limit: {
    when: 'Build',
    who: 'repository',
    default: 3,
    help: 'a whole number of attempts, 1 or more',
    parse: (value: string): Parsed =>
      /^[1-9]\d*$/.test(value)
        ? { value: Number(value) }
        : { problem: 'limit must be a whole number of attempts, 1 or more.' },
  },
  'research-budget': {
    when: 'Plan',
    who: 'repository',
    // About what a frame of a small project cost in measured trials: enough to read and count,
    // not enough to read everything.
    default: 30000,
    help: 'the output tokens a researched brief may spend, such as 30000 or 30k',
    parse: tokensOf('research-budget', '30000 or 30k'),
  },
  'research-sources': {
    when: 'Plan',
    who: 'repository',
    default: '',
    help: 'the sources that a research uses, separated by commas, such as repository,decisions',
    parse: sourceNames('research-sources', 'repository,decisions'),
  },
  'plan-budget': {
    when: 'Plan',
    who: 'repository',
    // The target the trials set for a plan, questions included (#266).
    default: 10000,
    help: 'the output tokens a plan may spend, questions included, such as 10000 or 10k',
    parse: tokensOf('plan-budget', '10000 or 10k'),
  },
  'prd-budget': {
    when: 'Plan',
    who: 'repository',
    default: 25000,
    help: 'the output tokens a PRD may spend, such as 25000 or 25k',
    parse: tokensOf('prd-budget', '25000 or 25k'),
  },
  'goal-readings': {
    when: 'Goals',
    who: 'repository',
    default: 3,
    help: 'how many times a goal reads its number in the same commit, 1 or more; the middle one counts',
    parse: wholeNumber('goal-readings', 1),
  },
  'goal-patience': {
    when: 'Goals',
    who: 'repository',
    default: 2,
    help: 'how many attempts in a row without a gain end a goal, 1 or more',
    parse: wholeNumber('goal-patience', 1),
  },
  'goal-files': {
    when: 'Goals',
    who: 'repository',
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
    when: 'Build',
    who: 'repository',
    default: 'on',
    help: `one of ${CHAIN.join(', ')}`,
    parse: (value: string): Parsed =>
      (CHAIN as readonly string[]).includes(value)
        ? { value }
        : { problem: `chain must be one of ${CHAIN.join(', ')}.` },
  },
  checkpoints: {
    when: 'Release',
    who: 'repository',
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
    when: 'Release',
    who: 'repository',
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
    when: 'Release',
    who: 'repository',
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
} as const satisfies Record<string, Setting>
