// A repository chooses test files by path, without requiring one particular test runner.
import { execFileSync } from 'node:child_process'
import { posix } from 'node:path'
import { program } from '../shared/program.js'
import { DEFAULT_TEST_PATHS } from './settings/checks.js'

/**
 * Node ignores the case of a glob on macOS and not on Linux, where *Test.* would stop finding latest.zz. A
 * capital becomes a character without a case, so a pattern finds the same files everywhere.
 */
const cased = (text: string) =>
  text.replace(/[A-Z]/g, (letter) => String.fromCharCode(0xe000 + letter.charCodeAt(0)))

export const matchesTestPath = (path: string, patterns: readonly string[]) =>
  patterns.some((pattern) => posix.matchesGlob(cased(path), cased(pattern)))

/** Every file of the project that Git does not ignore. */
export function projectFiles(root: string): string[] {
  return execFileSync(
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
}

export function detectTestPaths(root: string): string[] {
  const paths = projectFiles(root)
  return DEFAULT_TEST_PATHS.split(',').filter((pattern) =>
    paths.some((path) => matchesTestPath(path, [pattern])),
  )
}
