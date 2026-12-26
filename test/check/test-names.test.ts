// The name of a test in a spec is a sentence, and in many languages a test is a function (#641).
import { expect, it } from 'vitest'
import { findTest, type TestStatus } from '../../src/check/tests.js'

const status = (names: Record<string, TestStatus>, name: string) =>
  findTest(new Map(Object.entries(names)), name)

it.each([
  'tests/test_titles.py::test_trims_the_ends',
  'tests/test_titles.py::TestTitles::test_trims_the_ends[two words]',
  'TestTrimsTheEnds',
  'TestTitles/trims_the_ends',
  'titles::tests::trims_the_ends',
  'app.TitlesTest > trimsTheEnds()',
  'Titles.Tests.TitlesTest.TrimsTheEnds',
  'TitlesTest > testTrimsTheEnds',
])('finds a sentence in %s', (full) => {
  expect(status({ [full]: 'passed' }, 'trims the ends')).toBe('passed')
  expect(status({ [full]: 'failed' }, 'Trims the ends')).toBe('failed')
})

it.each([
  ['a part of it', 'test_trims_the_ends_of_all', 'trims the ends'],
  ['the end of another one', 'test_never_trims_the_ends', 'trims the ends'],
  ['a sentence with other marks', 'titles > trims the ends!', 'trims the ends'],
  ['a name without letters', 'test_', '...'],
])('never takes %s', (_, full, name) => {
  expect(status({ [full]: 'passed' }, name)).toBeNull()
})

it('prefers the exact name, and a failure of any that fits', () => {
  expect(status({ 'a > keeps it': 'passed', test_keeps_it: 'failed' }, 'keeps it')).toBe('passed')
  expect(status({ 'a::test_keeps_it': 'passed', TestKeepsIt: 'failed' }, 'keeps it')).toBe('failed')
})
