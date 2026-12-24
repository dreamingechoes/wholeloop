// A repository chooses test files by path, without requiring one particular test runner.
import { execFileSync } from 'node:child_process'
import { posix } from 'node:path'
import { program } from '../shared/program.js'
import { DEFAULT_TEST_PATHS } from './config.js'

export const matchesTestPath = (path: string, patterns: readonly string[]) =>
  patterns.some((pattern) => posix.matchesGlob(path, pattern))

export function detectTestPaths(root: string): string[] {
  const paths = execFileSync(
    program('git'),
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
    .split('\0')
    .filter(Boolean)
  return DEFAULT_TEST_PATHS.split(',').filter((pattern) =>
    paths.some((path) => matchesTestPath(path, [pattern])),
  )
}
