// Where the names of the tests of a check come from (#640): the report that it wrote, the lines that the
// project describes, or the ones that wl knows. What none of them reads stays unproven.
import { type Dirent, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Config } from './config.js'
import type { Conventions } from './conventions.js'
import { junitResults } from './junit.js'
import { settingValues } from './settings.js'
import { formatResults, outputLines, testLines } from './test-format.js'
import { matchesTestPath } from './test-paths.js'
import { TestResults, testResults } from './tests.js'

export interface TestSource {
  /** The files of the report, relative to where the checks run. */
  report: string[]
  format: string | null
  /** What the conventions of the project say, for when nobody chose (#641). */
  found?: Pick<Conventions, 'lines' | 'report'>
}
export interface TestNames {
  results: TestResults
  from?: 'report' | 'format' | 'known'
  /** Why the source that the project chose gave nothing. */
  problem?: string
}

const LARGEST = 20 * 1024 * 1024
const NOWHERE = new Set(['.git', 'node_modules'])

/**
 * Where to look for the results of the tests, from the settings and from what the conventions
 * found.
 */
export function testSource(
  config: Config | null,
  found?: Pick<Conventions, 'lines' | 'report'>,
): TestSource {
  const value = (key: string) =>
    String(settingValues(config).find((setting) => setting.key === key)?.value)
  const [report, format] = [value('test-report'), value('test-format')]
  return {
    report: report === 'none' ? [] : report.split(','),
    format: format === 'detect' ? null : format,
    ...(found ? { found } : {}),
  }
}

function under(root: string, folder: string): string[] {
  let entries: Dirent[]
  try {
    entries = readdirSync(join(root, folder), { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name
    if (entry.isDirectory()) return NOWHERE.has(entry.name) ? [] : under(root, path)
    return entry.isFile() ? [path] : []
  })
}

function reportFiles(root: string, patterns: readonly string[]): string[] {
  return patterns.flatMap((pattern) => {
    if (!/[*?[{]/.test(pattern)) return [pattern]
    const fixed = pattern.split('/').slice(0, -1)
    const glob = fixed.findIndex((part) => /[*?[{]/.test(part))
    const from = (glob < 0 ? fixed : fixed.slice(0, glob)).join('/')
    return under(root, from).filter((path) => matchesTestPath(path, [pattern]))
  })
}

type Stamps = ReadonlyMap<string, string>
/** What each report is before a check, so that the one of an earlier run is told apart. */
export function reportStamps(root: string, source: TestSource): Stamps {
  const report = [...source.report, ...(source.found?.report ?? [])]
  const stamps = new Map<string, string>()
  for (const path of reportFiles(root, report))
    try {
      const { ino, size, ctimeMs, mtimeMs } = lstatSync(join(root, path))
      stamps.set(path, [ino, size, ctimeMs, mtimeMs].join(':'))
    } catch {
      // It is not there yet, which is the usual case.
    }
  return stamps
}

function reported(root: string, source: TestSource, before: Stamps): TestNames {
  const results = new TestResults()
  const now = reportStamps(root, { report: source.report, format: null })
  const written = [...now].filter(([path, stamp]) => before.get(path) !== stamp)
  for (const [path] of written) {
    const file = join(root, path)
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.size > LARGEST) continue
    results.add(junitResults(readFileSync(file, 'utf8')))
  }
  if (results.size) return { results, from: 'report' }
  const named = source.report.join(', ')
  return {
    results,
    problem: written.length
      ? `the report ${named} names no test`
      : now.size
        ? `the report ${named} is from an earlier run`
        : `this check did not write the report ${named}`,
  }
}

/**
 * The tests that a check ran, from the first place that has any: the report, the lines that the
 * project describes, or the ones that are known. A report that was there before the check does not
 * count. When nothing can be read, it says why.
 */
export function readTests(
  output: string,
  root: string,
  source: TestSource,
  before: Stamps,
): TestNames {
  let problem: string | undefined
  if (source.report.length) {
    const found = reported(root, source, before)
    if (found.results.size) return found
    problem = found.problem
  }
  const lines = source.format ? testLines(source.format) : null
  if (lines && !('problem' in lines)) {
    const results = formatResults(outputLines(output), lines)
    if (results.size) return { results, from: 'format', ...(problem ? { problem } : {}) }
    problem ??= 'no line of the output is like the ones in test-format'
  }
  const results = testResults(output)
  const { report = [], lines: known = [] } = source.found ?? {}
  // Several languages can be in one check, and a failure of any of them stays.
  const more = [
    ...(report.length ? [reported(root, { report, format: null }, before).results] : []),
    ...known.flatMap((value) => {
      const format = testLines(value)
      return 'problem' in format ? [] : [formatResults(outputLines(output), format)]
    }),
  ]
  for (const one of more) results.join(one)
  return {
    results,
    ...(results.size ? { from: 'known' as const } : {}),
    ...(problem ? { problem } : {}),
  }
}
