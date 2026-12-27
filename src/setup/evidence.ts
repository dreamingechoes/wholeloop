// Whether wl can read which tests ran, asked once the checks of a project pass (#640). A way of reading them
// is kept only after it has read what those checks printed or wrote.
import { configTarget, readTarget, targetName, writeTarget } from '../check/config.js'
import { withSetting } from '../check/settings.js'
import { formatResults, outputLines, testLines } from '../check/test-format.js'
import type { TestSource } from '../check/test-source.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Trial } from './trial.js'

type TestSetting = { key: 'test-report' | 'test-format'; value: string }
export type Tried = { trial: Trial; output: string }

/** The way of reading the tests that a person gives to a trial, as in test-report=<file>. */
export function testSetting(arg: string): TestSetting | null {
  const [, key, value = ''] = /^(test-report|test-format)=(.+)$/s.exec(arg) ?? []
  return key ? { key: key as TestSetting['key'], value: value.trim() } : null
}

/** A way of reading the tests, refused as `wl config set` refuses it, before anything runs. */
export function sourceFrom({ key, value }: TestSetting): TestSource {
  const checked = withSetting(null, key, value)
  if ('problem' in checked)
    throw new CliError(checked.problem, EXIT.refused, `write it as ${key}=<value>.`)
  return key === 'test-report'
    ? { report: value.split(',').map((one) => one.trim()), format: null }
    : { report: [], format: value }
}

/** Write one setting that was proved. It does not ask, so ask before. */
export function keep(root: string, { key, value }: TestSetting, shared: boolean): string {
  const target = configTarget(root, shared)
  const result = withSetting(readTarget(root, target), key, value)
  if ('problem' in result)
    throw new CliError(result.problem, EXIT.refused, `write it as ${key}=<value>.`)
  writeTarget(root, target, result.config)
  return `Set ${key} to ${value} in ${targetName(target)}.`
}

const LIKELY = /\b(?:pass(?:ed)?|ok|done|success|succeeded|proven|fail(?:ed)?)\b|[✓✔√]/i
/** Some lines of the output, the ones that can be about a test first. */
export function sample(output: string, most = 8): string[] {
  const lines = outputLines(output)
    .map((line) => line.trimEnd().slice(0, 160))
    .filter((line) => line.trim())
  const likely = lines.filter((line) => LIKELY.test(line))
  return (likely.length ? likely : lines).slice(0, most)
}

export const UNREAD =
  'wl cannot read which tests ran, so a criterion that names a test stays unproven.'
/** What a person or a client can do about it, in the order that asks the least of the project. */
export const WAYS = [
  'The checks write a report in the JUnit format: wl setup --try test-report=<file>',
  'You say how a line of a test looks: wl setup --try "test-format=passed=<line>;failed=<line>", with {name} in it',
  'Nothing: the criteria are checked by a command',
]

type Read = (question: string) => Promise<string | null>
type Try = (source: TestSource) => Promise<Tried>

/** Asks in a terminal until one way reads the tests, or the person goes on without it. */
export async function askTests(
  root: string,
  output: string,
  say: (text: string) => void,
  read: Read,
  attempt: Try,
): Promise<void> {
  say(
    [
      `\n${UNREAD}`,
      'This is some of what the checks print:',
      ...sample(output).map((line) => `    ${line}`),
      '  1  The checks write a report in the JUnit format, and I name its file',
      '  2  I say how a line of a test looks',
      '  3  Go on: the criteria will be checked by a command (recommended)',
    ].join('\n'),
  )
  for (;;) {
    const typed = (await read('> '))?.trim()
    if (typed === undefined || typed === '' || typed === '3') return
    if (typed === '1') {
      const file = (await read('  The file, or a pattern such as reports/*.xml: '))?.trim()
      if (!file) return
      const setting: TestSetting = { key: 'test-report', value: file }
      const { trial } = await attempt(sourceFrom(setting))
      if (trial.tests?.from === 'report') return say(keep(root, setting, false))
      say(`Nothing was set: ${trial.tests?.problem ?? 'the checks did not pass'}.`)
    } else if (typed === '2') {
      say('  Copy a line of each, with {name} in the place of the name and {any} for what changes.')
      const passed = await read('  A test that passed: ')
      const failed = passed && (await read('  A test that failed: '))
      if (!passed || !failed) return
      const setting: TestSetting = {
        key: 'test-format',
        value: `passed=${passed.trim()};failed=${failed.trim()}`,
      }
      const lines = testLines(setting.value)
      if ('problem' in lines) say(`Nothing was set: ${lines.problem}`)
      else if (formatResults(outputLines(output), lines).size)
        return say(keep(root, setting, false))
      else say('Nothing was set: no line of that output is like these.')
    }
    say('Write 1, 2 or 3.')
  }
}
