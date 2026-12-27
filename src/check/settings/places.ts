// The settings that say where the work lives and which templates it follows.
import type { Parsed, Setting } from './setting.js'

export const WORKTREES = ['on', 'off'] as const

/** Where specs and build checkouts live: the person's own folder or the repository (#460). */
export const WORKSPACES = ['user', 'repository'] as const

/** Only the form is judged here: wl config set reads the file, which needs a repository (#468). */
const templateSetting = (use: string, fallback: 'built-in' | 'detect') => ({
  default: fallback,
  help: `${fallback === 'detect' ? 'detect, ' : ''}built-in, or the path of the Markdown file that ${use} follow`,
  parse: (value: string): Parsed =>
    value.trim()
      ? { value: value.trim() }
      : { problem: `Give the path of a Markdown file, or ${fallback}.` },
})

export const placesSettings = {
  worktrees: {
    when: 'Build',
    who: 'repository',
    default: 'on',
    help: `one of ${WORKTREES.join(', ')}`,
    parse: (value: string): Parsed =>
      (WORKTREES as readonly string[]).includes(value)
        ? { value }
        : { problem: `worktrees must be one of ${WORKTREES.join(', ')}.` },
  },
  workspace: {
    when: 'Where things live and how they look',
    who: 'any layer',
    default: 'user',
    help: 'user or repository: whether specs and build checkouts live in ~/.wholeloop/projects/ or in .wholeloop/',
    parse: (value: string): Parsed =>
      (WORKSPACES as readonly string[]).includes(value)
        ? { value }
        : { problem: `workspace must be one of ${WORKSPACES.join(', ')}.` },
  },
  'spec-template': { ...templateSetting('specs', 'built-in'), when: 'Plan', who: 'any layer' },
  'prd-template': { ...templateSetting('PRDs', 'built-in'), when: 'Plan', who: 'any layer' },
  'pr-template': {
    ...templateSetting('pull requests', 'detect'),
    when: 'Review',
    who: 'any layer',
  },
  'issue-template': {
    ...templateSetting('published issues', 'built-in'),
    when: 'Plan',
    who: 'any layer',
  },
  'signal-template': {
    ...templateSetting('the tasks of signals', 'built-in'),
    when: 'Signals',
    who: 'any layer',
  },
  attribution: {
    when: 'Build',
    who: 'any layer',
    default: 'drop',
    help: 'drop or keep: whether commits name the co-authors that the reason of a build adds',
    parse: (value: string): Parsed =>
      value === 'drop' || value === 'keep'
        ? { value }
        : { problem: 'attribution must be drop or keep.' },
  },
} as const satisfies Record<string, Setting>
