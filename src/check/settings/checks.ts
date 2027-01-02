// The settings of the checks: what prepares a checkout, what counts as a test and how the app starts.

import { isAbsolute } from 'node:path'
import { VARIABLE } from '../../shared/variables.js'
import { testLines } from '../test-format.js'
import type { Parsed, Setting } from './setting.js'

const TEST_SENSITIVITY = ['required', 'reported', 'off'] as const

export type TestSensitivity = (typeof TEST_SENSITIVITY)[number]

/** The usual ways of naming a test, in any language: its folder, or a word before or after its name. */
export const DEFAULT_TEST_PATHS = [
  ...['**/test/**', '**/tests/**', '**/__tests__/**', '**/spec/**', '**/Tests/**', '**/*.Tests/**'],
  ...['**/*.test.*', '**/*.spec.*', '**/*_test.*', '**/*_spec.*', '**/*-test.*', '**/*-spec.*'],
  ...['**/test_*.*', '**/*Test.*', '**/*Tests.*', '**/*Spec.*'],
].join(',')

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

export const checksSettings = {
  setup: {
    when: 'Build',
    who: 'repository',
    default: 'detect',
    help: 'detect, none, or the command that installs what the checks need in a new worktree',
    parse: (value: string): Parsed =>
      value ? { value } : { problem: 'setup needs a command, detect or none.' },
  },
  format: {
    when: 'Build',
    who: 'repository',
    default: 'detect',
    help: 'detect, none, or the command that formats the files before wl check --for runs the checks',
    parse: (value: string): Parsed =>
      value.trim()
        ? { value: value.trim() }
        : { problem: 'format needs a command, detect or none.' },
  },
  'worktree-links': {
    when: 'Build',
    who: 'repository',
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
  'turn-silence': {
    when: 'Build',
    who: 'any layer',
    default: 'auto',
    help: 'the minutes that a client can say nothing with no command at work before its turn ends, from 1, auto for the measured limit of each client, or none',
    parse: (value: string): Parsed =>
      value === 'auto' || value === 'none'
        ? { value }
        : /^[1-9]\d{0,3}$/.test(value)
          ? { value: Number(value) }
          : { problem: 'turn-silence must be a whole number of minutes, auto or none.' },
  },
  'turn-env': {
    when: 'Build',
    who: 'any layer',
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
    when: 'Build',
    who: 'repository',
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
    when: 'Build',
    who: 'repository',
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
    when: 'Build',
    who: 'repository',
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
    when: 'Build',
    who: 'repository',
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
    when: 'Build',
    who: 'repository',
    default: 'detect',
    help: 'detect, or how a line of the checks says that a test passed or failed, as in passed=DONE {name} in {any};failed=BROKEN {name}',
    parse: (value: string): Parsed => {
      if (value === 'detect') return { value }
      const lines = testLines(value)
      return 'problem' in lines ? lines : { value }
    },
  },
  host: {
    when: 'Review',
    who: 'repository',
    default: 'github',
    help: 'github or gitlab, overriding the origin remote',
    parse: (value: string): Parsed =>
      value === 'github' || value === 'gitlab'
        ? { value }
        : { problem: 'host must be github or gitlab.' },
  },
  // The app an attempt starts for criteria checked by app command (#411). Empty means none.
  'app-start': {
    when: 'Build',
    who: 'repository',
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
    when: 'Build',
    who: 'repository',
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
    when: 'Build',
    who: 'repository',
    default: 60,
    help: 'the seconds to wait for app-ready, 1 to 600',
    parse: (value: string): Parsed =>
      /^[1-9]\d*$/.test(value) && Number(value) <= 600
        ? { value: Number(value) }
        : { problem: 'app-timeout must be a whole number of seconds from 1 to 600.' },
  },
  'test-sensitivity': {
    when: 'Build',
    who: 'repository',
    default: 'required' as TestSensitivity,
    help: `one of ${TEST_SENSITIVITY.join(', ')}`,
    parse: (value: string): Parsed =>
      (TEST_SENSITIVITY as readonly string[]).includes(value)
        ? { value }
        : { problem: `test-sensitivity must be one of ${TEST_SENSITIVITY.join(', ')}.` },
  },
} as const satisfies Record<string, Setting>
