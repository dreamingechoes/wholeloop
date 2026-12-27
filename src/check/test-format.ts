// How a project says what a line about a test looks like in its output (#640), as in
// "passed=DONE {name} in {any};failed=BROKEN {name}". It is a line and not a regular expression, because
// it is copied from the output by a person who does not have to know one.
import { ANSI } from '../shared/text.js'
import { TestResults, type TestStatus } from './tests.js'

type TestLines = { status: TestStatus; pattern: RegExp }[]
const KINDS: readonly TestStatus[] = ['failed', 'skipped', 'passed']

const literal = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')

function pattern(line: string): RegExp | null {
  const parts = line.split(/(\{name\}|\{any\})/)
  if (parts.filter((part) => part === '{name}').length !== 1) return null
  // A line that is only a name would take whatever the tool prints for a test.
  if (!parts.some((part) => !/^\{(?:name|any)\}$/.test(part) && part.trim())) return null
  const source = parts.map((part) =>
    // A name can have what comes after it, as in "rounds (up) (3 ms)", so it takes all that it can.
    part === '{name}' ? '(.+)' : part === '{any}' ? '.*?' : literal(part),
  )
  return new RegExp(`^\\s*${source.join('')}\\s*$`)
}

/**
 * Read the setting `test-format`, or say what is wrong with it. It needs the line of a test that
 * passed and the one of a test that failed.
 */
export function testLines(value: string): TestLines | { problem: string } {
  const found = new Map<TestStatus, RegExp[]>()
  for (const entry of value.split(';').filter((one) => one.trim())) {
    const at = entry.indexOf('=')
    const kind = entry.slice(0, at).trim() as TestStatus
    const line = pattern(entry.slice(at + 1).trim())
    if (at < 0 || !KINDS.includes(kind) || !line)
      return {
        problem:
          'test-format needs a line for each result, with {name} where the name of the test is and {any} for what changes.',
      }
    found.set(kind, [...(found.get(kind) ?? []), line])
  }
  // Without the line of a failure, a test that failed would look like one that did not run.
  if (!found.has('passed') || !found.has('failed'))
    return { problem: 'test-format needs the line of a test that passed and of one that failed.' }
  // The ones that are not a pass go first, so a line that fits two never counts as passed.
  return KINDS.flatMap((status) =>
    (found.get(status) ?? []).map((pattern) => ({ status, pattern })),
  )
}

/** The lines of an output. A tool that rewrites its line, as a progress does, ends each one with a return. */
export const outputLines = (output: string) => output.replace(ANSI, '').split(/\r\n?|\n/)

/** The tests that those lines name. A line that fits none is left out. */
export function formatResults(lines: readonly string[], format: TestLines) {
  const results = new TestResults()
  for (const line of lines)
    for (const { status, pattern } of format) {
      const name = pattern.exec(line)?.[1]?.trim()
      if (!name) continue
      results.say(name, status)
      break
    }
  return results
}
