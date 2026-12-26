// Which tests a check's output says passed, failed or were skipped (#38), so a criterion
// "checked by test" is verified against what really ran rather than against the agent's word.
// Each pattern reads one runner's line format; output no pattern recognises yields no results,
// and the criterion is then reported as not verifiable, never as passed.
import { ANSI } from '../shared/text.js'

export type TestStatus = 'passed' | 'failed' | 'skipped'

// A trailing duration, as each runner prints it: "(0.37ms)", "(3 ms)", " 12ms".
const DURATION = /\s+\(?\d+(?:\.\d+)?\s?m?s\)?$/
interface LineFormat {
  pattern: RegExp
  /** The capture groups holding the status mark and the test name. */
  groups: [mark: number, name: number]
  /** Whether lines end with a duration, which is not part of the name. */
  timed: boolean
  status: (mark: string, line: string) => TestStatus
}

const LINE_FORMATS: LineFormat[] = [
  // node --test (spec reporter), Vitest with --reporter=verbose, Jest with verbose output.
  {
    pattern: /^\s*([✔✓✖✗×✕﹣↓○])\s+(?:skipped\s+)?(.+)$/,
    groups: [1, 2],
    timed: true,
    status: (mark, line) =>
      /# (SKIP|TODO)\b/.test(line) || '﹣↓○'.includes(mark)
        ? 'skipped'
        : '✔✓'.includes(mark)
          ? 'passed'
          : 'failed',
  },
  // TAP, as node --test --test-reporter=tap and many other runners print it.
  {
    pattern: /^\s*(not ok|ok)\s+\d+\s+-\s+(.+)$/,
    groups: [1, 2],
    timed: false,
    status: (mark, line) =>
      /#\s*(SKIP|TODO)\b/i.test(line) ? 'skipped' : mark === 'ok' ? 'passed' : 'failed',
  },
  // pytest -v: "tests/test_titles.py::test_collapses PASSED [ 50%]".
  {
    pattern: /^(\S+::\S+)\s+(PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS)\b/,
    groups: [2, 1],
    timed: false,
    status: (mark) => (mark === 'PASSED' ? 'passed' : mark === 'SKIPPED' ? 'skipped' : 'failed'),
  },
]

/** Every test name the output reports, with its status; a failure anywhere wins over a pass. */
export function testResults(output: string): Map<string, TestStatus> {
  const results = new Map<string, TestStatus>()
  for (const raw of output.replace(ANSI, '').split(/\r?\n/)) {
    const line = raw.trimEnd()
    for (const format of LINE_FORMATS) {
      const match = format.pattern.exec(line)
      if (!match) continue
      const mark = match[format.groups[0]] ?? ''
      const name = (match[format.groups[1]] ?? '')
        .replace(/\s+#\s*(SKIP|TODO)\b.*$/i, '')
        .replace(format.timed ? DURATION : /$^/, '')
        .trim()
      if (!name) break
      const status = format.status(mark, line)
      // The same name can appear twice, as in node's closing list of failures: a failure stays.
      if (results.get(name) !== 'failed') results.set(name, status)
      break
    }
  }
  return results
}

/** The name of a test without its file and suites. */
export const lastPart = (full: string) =>
  full
    .split(/\s+[>›]\s+|::/)
    .at(-1)
    ?.trim() ?? full

const named = (full: string, name: string) => lastPart(full) === name || full.endsWith(` > ${name}`)

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
/**
 * In many languages a test is a function, so the words of its name have to be written as test_trims_the_ends or
 * TestTrimsTheEnds (#641). All of the name has to be there: only its spaces, its marks and "test" can change.
 */
function asFunction(full: string, name: string): boolean {
  const words = letters(name)
  const own = letters(functionName(full) ?? '')
  return words !== '' && (own === words || own === `test${words}`)
}

/** The function of a reported name, as its file has it, or null when the name is a sentence. */
export function functionName(full: string): string | null {
  const part = lastPart(full).replace(/\([^\s()]*\)$|\[[^\]]*\]$/, '')
  return part && !/\s/.test(part) ? (part.split(/[/.#]/).at(-1) ?? null) : null
}

/** Whether a reported name is this test, also when the name has the mark that separates its suites. */
export const namesTest = (full: string, name: string) => named(full, name) || asFunction(full, name)

/**
 * The status of the test a criterion names. A runner prints the full path of a test, such as
 * "file > suite > name" or "tests/test_x.py::test_name", so the name also matches its last
 * segment; it never matches a mere substring, which could confirm the wrong test.
 */
export function findTest(results: Map<string, TestStatus>, name: string): TestStatus | null {
  const exact = results.get(name)
  if (exact) return exact
  for (const same of [named, asFunction]) {
    let found: TestStatus | null = null
    for (const [full, status] of results) {
      if (!same(full, name)) continue
      if (status === 'failed') return status
      found = found === 'passed' ? found : status
    }
    if (found) return found
  }
  return null
}
