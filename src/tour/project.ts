// The invented project of wl tour (#622): its files, and what the script writes in
// place of a model.

export const SLUG = 'collapse-title-spaces'
export const METRIC = 'titles-edited-by-hand'
/** Invented, and said to be where it is shown. */
export const READING = '3.1%'

export const TASK = {
  id: '7',
  title: 'Titles keep repeated spaces',
  url: 'https://code.invalid/tour/titles/issues/7',
  body: `Titles that people paste often have several spaces in a row.

## Acceptance criteria
- [ ] Several spaces become one — checked by test "several spaces become one"
- [ ] The ends of a title are trimmed — checked by test "the ends are trimmed"
`,
}

const BEFORE = `// Cleans the title of a task before it is saved.
module.exports = (value) => value
`
/** It only corrects the first group of spaces, which is what the model of the tour overlooks. */
export const FLAWED = BEFORE.replace('=> value\n', "=> value.trim().replace('  ', ' ')\n")
export const CORRECT = BEFORE.replace('=> value\n', "=> value.trim().replaceAll(/ +/g, ' ')\n")
/** The review asks for the reason of what the next reader could simplify. */
export const REVIEWED = CORRECT.replace(
  'module.exports',
  '// Only spaces: a tab can separate two columns that somebody pasted.\nmodule.exports',
)

const TESTS = `const { test } = require('node:test')
const assert = require('node:assert/strict')
const title = require('./titles.js')

test('a title without spaces is kept', () => assert.equal(title('Report'), 'Report'))
test('one space is kept', () => assert.equal(title('Weekly report'), 'Weekly report'))
`
export const NEW_TESTS = `${TESTS}test('several spaces become one', () => assert.equal(title('Weekly   report  2'), 'Weekly report 2'))
test('the ends are trimmed', () => assert.equal(title(' Report '), 'Report'))
`

const SETTINGS = {
  checks: [{ name: 'test', command: 'node --test --test-reporter=spec' }],
  bindings: { [`metric.${METRIC}`]: { channel: 'person', source: 'a count of the edited titles' } },
}

export const FILES: Readonly<Record<string, string>> = {
  'titles.js': BEFORE,
  'titles.test.js': TESTS,
  '.gitignore': '.wholeloop/work/\n.wholeloop/worktrees/\n',
  '.wholeloop/config.json': `${JSON.stringify(SETTINGS, null, 2)}\n`,
}

export const SPEC = `---
slug: ${SLUG}
status: draft
---
# Collapse repeated spaces in titles

## Goal
A title never has two spaces in a row, so nobody has to correct it by hand.

## Context
titles.js returns the title as it was written.

## Acceptance criteria
- [ ] Several spaces become one — checked by test "several spaces become one"
- [ ] The ends of a title are trimmed — checked by test "the ends are trimmed"

## Success
- [ ] Few titles are corrected by hand — checked by metric "${METRIC}" at most 5%

## Out of scope
- Tabs.

## Checks
node --test

## Open questions
`
