// Matching a test path establishes what to inspect, not what the file contains.
import { expect, it } from 'vitest'
import { testsOf } from '../../src/review/qa-evidence.js'
import { NO_RECORDED_CHECKS, question } from '../../src/review/qa-prompt.js'

const input = {
  checks: [NO_RECORDED_CHECKS],
  goal: 'Count rows.',
  criteria: ['Tested.'],
  tests: ['shared', 'rows'],
  guide: '',
  diff: '',
}

it('separates missing check results from missing test evidence', () => {
  const prompt = question(input, 'read', input.criteria)
  expect(prompt).toContain('Passing belongs to the project checks')
  expect(prompt).toContain('another platform')
  expect(question({ ...input, checks: ['unit passed'] }, 'read', input.criteria)).not.toContain(
    'Passing belongs to the project checks',
  )
})

it('accounts for shared files without reporting them as weak tests', () => {
  const test = { file: 'rows', mistake: 'none', evidence: 'No assertion.' }
  const fixture = { file: 'shared', mistake: 'no tests', evidence: 'Shared data.' }
  expect(testsOf(input.tests, { tests: [fixture, test] })).toEqual([test])
  expect(testsOf(input.tests, { tests: [test] })).toBeNull()
  expect(question(input, 'tests', input.tests)).toContain('no tests')
})

it.each(['read', 'test'] as const)('keeps the %s reader separate from its command', (kind) => {
  const prompt = question(input, kind, input.criteria)
  expect(prompt).toContain('You may only inspect files')
  expect(prompt).toContain('Do not edit files or run tests yourself')
  expect(prompt).toContain('wl runs your command in a fresh disposable copy')
  expect(prompt).toContain('may edit files and run the project tests')
  expect(prompt).toContain('no network, no credentials and no access outside the copy')
  expect(prompt).toContain('introduce the mistake in its copy of the code')
  expect(prompt).toContain('run the tests that should catch it')
  expect(prompt).toContain('exit 1 if they still pass')
  expect(prompt).toContain('exit 0 if they catch it')
  expect(prompt).toContain('exit 125')
})

it.each(['split', 'tests', 'judge'] as const)(
  'keeps the %s role on file inspection alone',
  (kind) => {
    const prompt = question(input, kind, input.criteria)
    expect(prompt).toContain('You may only inspect files')
    expect(prompt).not.toContain('may edit files')
  },
)
