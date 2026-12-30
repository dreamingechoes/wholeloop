// Matching a test path establishes what to inspect, not what the file contains.
import { expect, it } from 'vitest'
import { testsOf } from '../../src/review/qa-evidence.js'
import { question } from '../../src/review/qa-prompt.js'

const input = {
  checks: ['No recorded checks for this outside change.'],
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
})

it('accounts for shared files without reporting them as weak tests', () => {
  const test = { file: 'rows', mistake: 'none', evidence: 'No assertion.' }
  const fixture = { file: 'shared', mistake: 'no tests', evidence: 'Shared data.' }
  expect(testsOf(input.tests, { tests: [fixture, test] })).toEqual([test])
  expect(testsOf(input.tests, { tests: [test] })).toBeNull()
  expect(question(input, 'tests', input.tests)).toContain('no tests')
})
