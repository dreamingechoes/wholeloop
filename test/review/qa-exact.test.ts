// A criterion can be about its spaces. What the readers and the request show has to keep them.
import { expect, it } from 'vitest'
import { acceptanceTable } from '../../src/pr/recorded.js'
import { divide } from '../../src/review/qa-evidence.js'
import { codeLabel } from '../../src/shared/text.js'
import { ok, project, replies } from './qa-fixture.js'

const spaces = "'a  b' becomes 'a b', and 'a   b' too"

it.each([
  ['in one part', ["'a b' becomes 'a b', and 'a b' too"], [spaces]],
  [
    'in two parts',
    ["'a b' becomes 'a b',", "and 'a b' too"],
    ["'a  b' becomes 'a b',", "and 'a   b' too"],
  ],
])('keeps the spaces of a criterion that a reader copied %s', (_, copied, kept) => {
  const parts = divide([spaces], { criteria: [{ id: 1, parts: copied }] })
  expect(parts?.map(({ text }) => text)).toEqual(kept)
})

it('still refuses a part with other words', () => {
  expect(divide([spaces], { criteria: [{ id: 1, parts: ["'a b' becomes 'ab'"] }] })).toBeNull()
})

it('shows them in the request, and still keeps a label in one line', async () => {
  const { run } = await project('opencode', 1, { criteria: [spaces] })
  const report = await run({
    split: { criteria: [{ id: 1, parts: ["'a b' becomes 'a b', and 'a b' too"] }] },
    reader: { answers: [ok] },
    tests: {
      tests: [{ ...replies.tests.tests[0], mistake: 'Removing every space.' }],
    },
  })
  expect(report.criteria[0]?.parts[0]?.text).toBe(spaces)
  expect(acceptanceTable(report, false)).toContain(`| \` ${spaces} \` | met |`)
  expect(codeLabel('a\n\n| b')).toBe('` a | b `')
})
