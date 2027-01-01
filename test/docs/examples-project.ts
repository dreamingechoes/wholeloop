// The invented project where the examples of the reference run: a small module that writes dates.

const BEFORE = `// Writes the day of an invoice.
module.exports = (day) => day
`
const AFTER = `// Writes the day of an invoice.
const MONTHS = 'January February March April May June July August September October November December'

module.exports = (day) => {
  const [year, month, date] = day.split('-').map(Number)
  return \`\${date} \${MONTHS.split(' ')[month - 1]} \${year}\`
}
`
const TESTS = `const { test } = require('node:test')
const assert = require('node:assert/strict')
const written = require('./dates.js')

test('the year is written', () => assert.match(written('2026-12-07'), /2026/))
`

export const FILES: Readonly<Record<string, string>> = {
  'dates.js': BEFORE,
  'dates.test.js': TESTS,
  '.gitignore': '.wholeloop/work/\n.wholeloop/worktrees/\n',
  '.wholeloop/config.json': `${JSON.stringify(
    {
      checks: [{ name: 'test', command: 'node --test --test-reporter=spec' }],
      bindings: {
        'metric.questions-about-dates': { channel: 'person', source: 'the inbox of support' },
      },
    },
    null,
    2,
  )}\n`,
}

export const BUILT: Readonly<Record<string, string>> = {
  'dates.js': AFTER,
  'dates.test.js': `${TESTS}test('the month has its name', () => assert.equal(written('2026-12-07'), '7 December 2026'))
`,
}

export const BRIEF = `# Which date formats do we use?

## Question
Which date formats do we use?

## Answer
Only one: year, month and day in numbers, as in 2026-12-07.

## Findings
- Invoices write the day as it is stored. Source: dates.js, line 2.

## Unknowns
Whether anybody copies the date into another program.
`

export const PROBLEM = `# People do not understand our dates

## Problem
People read 2026-12-07 as the 12th of July, and write to support.

## Owner
The team of invoices.

## Evidence
- Support answered it nine times in November. Source: the inbox of support.

## Unknowns
- Whether other pages have the same problem.

## Success measure
Fewer than two questions about dates in a month.
`

export const SPEC = `---
slug: clear-dates
status: draft
---
# Show dates as day, month and year

## Goal
Everybody reads the date of an invoice the same way.

## Context
dates.js returns the day as it is stored.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"
- [ ] An invoice is easy to read — checked by the person

## Success
- [ ] Few people ask about a date — checked by metric "questions-about-dates" at most 2

## Rollout
Flag: flag.new-dates

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | always | none |
| 100% | always | always | none |

## Out of scope
- Other languages.

## Checks
node --test

## Open questions
`

export const GOAL = `## Goal
A search answers in less than 200 ms, because people leave when it is slower.

## Measure
- [ ] Searches are fast — checked by metric "search-time" at most 200
Read: on each commit
Smallest gain: 10

## Guardrails
- [ ] Nothing breaks — checked by metric "search-errors" at most 0

## Limits
Attempts: 5
Until: 2027-01-31
`

export const UPDATES = [
  {
    id: 'left-pad',
    title: 'Update left-pad to 1.3.0',
    body: 'Type: chore\n\nleft-pad 1.1.0 is behind.\n\n## Acceptance criteria\n- [ ] The tests pass — checked by test "the year is written"\n',
  },
]

export const ERRORS = [
  {
    id: 'E-412',
    title: 'Cannot read the month of an empty date',
    count: 31,
    people: 12,
    first: '2026-12-05T08:00:00Z',
    last: '2026-12-07T08:30:00Z',
  },
]

export const TASK = {
  id: '31',
  title: 'Invoices show the month as a number',
  author: 'ada',
  body: `Type: fix

People read 2026-12-07 as the 12th of July.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"
`,
}
export const QUEUE = [
  TASK,
  {
    id: '32',
    title: 'Show the time of a payment',
    author: 'ada',
    body: 'Type: feature',
    blockedBy: ['31'],
  },
]

/** What the script that plays the model writes for a task. */
export const changeOf = (slug: string, title: string) => ({
  slug,
  subject: 'fix(dates): name the month',
  files: BUILT,
  summary:
    'An invoice showed the month as a number.\n\n## What changes\n- The month has its name.\n\n## How to try it\n1. Run `node --test`.\n',
  spec: `---
slug: ${slug}
status: draft
---
# ${title}

## Goal
Everybody reads the date of an invoice the same way.

## Context
dates.js returns the day as it is stored.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"

## Out of scope
- Other languages.

## Checks
node --test

## Open questions
`,
})

/** What the script that plays the readers finds in the change and in the spec. Only one of them is right. */
export const FOUND = {
  correctness: [
    '--level important --file dates.js --line 6 --note "A day that is empty becomes “NaN undefined NaN”"',
    '--level important --file dates.js --line 2 --note "The names of the months are not in order"',
  ],
  'correctness/refute': [
    '1 confirmed --note "split gives one part, and the other two are undefined"',
    '2 refuted --note "They go from January to December, as the test shows"',
  ],
  criteria: [
    '--level important --file spec.md --line 14 --note "“Easy to read” does not say what somebody has to see"',
  ],
  'criteria/refute': ['1 confirmed --note "Two people could answer it in a different way"'],
}

export const PRD = `---
slug: readable-invoices
type: initiative
status: draft
---
# Everybody understands an invoice

## Problem
People write to support because they do not understand their invoice.

## Hypothesis
With dates in words and the total first, fewer people have to ask.

## Who it is for
Everybody who gets an invoice. The team of invoices decides.

## Goal
Everybody understands an invoice without asking.

## Acceptance
- [ ] The dates and the total of an invoice need no explanation.

## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| questions-about-invoices | adoption | 9 (measured 2026-12-01 · the inbox of support) | at most 3 | person: the inbox of support | one month | close after a month |

## Rollout
Flag: flag.readable-invoices

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 100% | always | always | none |

## Launch
N/A — Nobody has to be told.

## Risks
Somebody copies the date into another program.

## Out of scope
- Other languages.

## Slices
- [ ] month-names (feat): The month of a date has its name.
  Covers: acceptance 1; instruments questions-about-invoices; adds flag readable-invoices
- [ ] total-first (feat): The total is the first line of an invoice.
  Covers: acceptance 1
- [ ] plain-words (docs, after none): The help explains each word of an invoice.

## Open questions
`

export const RESERVED = `# Reserved checks

- [ ] A day with one digit has no zero before it — checked by command "node reserved/one-digit.mjs"
`

export const ONE_DIGIT = `import { createRequire } from 'node:module'
const written = createRequire(process.cwd() + '/')('./dates.js')
process.exit(written('2026-12-07').startsWith('0') ? 1 : 0)
`

/** Why these examples of the pages are run by hand, and not each time that the tests run. */
export const BY_HAND: Readonly<Record<string, string>> = {
  'wl policy rehearse --until draft --points spec,result --review angles':
    'The trial goes through a whole project for each of its situations, and it has tests of its own.',
  'wl policy grant --points spec,result --isolated':
    'It needs a container and a client that can sign in.',
}

/** The project of the first story: a module that writes the title of a note. */
const TITLE_TESTS = `const { test } = require('node:test')
const assert = require('node:assert/strict')
const title = require('./title.js')

test('takes away the spaces around', () => assert.equal(title(' My note '), 'My note'))
`
export const TITLES: Readonly<Record<string, string>> = {
  'title.js': `// Writes the title of a note.
module.exports = (text) => text.trim()
`,
  'title.test.js': TITLE_TESTS,
  'package.json': `{
  "name": "titles",
  "private": true,
  "scripts": { "test": "node --test --test-reporter=spec" }
}
`,
}
export const TITLE_SPEC = `---
slug: tidy-titles
status: draft
---
# Remove the double spaces of a title

## Goal
A title never has two spaces together, wherever it was copied from.

## Context
title.js only takes away the spaces at the start and at the end.

## Acceptance criteria
- [ ] There is one space between two words — checked by test "leaves one space between words"
- [ ] The spaces around are still taken away — checked by test "takes away the spaces around"

## Out of scope
- The titles that are already stored.

## Checks
npm test

## Open questions
`
const TIDY_TESTS = `${TITLE_TESTS}test('leaves one space between words', () => assert.equal(title('My   first  note'), 'My first note'))
`
/** It looks right and only corrects the first pair of spaces, which is what the test finds. */
export const TITLE_FIRST = {
  'title.js': `// Writes the title of a note.
module.exports = (text) => text.trim().replace('  ', ' ')
`,
  'title.test.js': TIDY_TESTS,
}
export const TITLE_DONE = {
  'title.js': `// Writes the title of a note.
module.exports = (text) => text.trim().replace(/ +/g, ' ')
`,
  'title.test.js': TIDY_TESTS,
}

const sliceSpec = (slug: string, title: string, goal: string, criterion: string) => `---
slug: ${slug}
status: draft
---
# ${title}

## Goal
${goal}

## Context
It is a part of readable-invoices.

## Acceptance criteria
- [ ] ${criterion}

## Out of scope
- Other languages.

## Checks
node --test

## Open questions
`
/** The project of the second story, and its three parts. */
export const INVOICES: Readonly<Record<string, string>> = {
  ...FILES,
  'invoice.js': `// Writes an invoice, one line for each part.
const written = require('./dates.js')
module.exports = ({ day, total }) => [written(day), total]
`,
  'help.md': '# Your invoice\n',
}
export const INVOICE_PROBLEM = `# People do not understand their invoice

## Problem
People write to us to ask what they have to pay and until when.

## Owner
The team of invoices.

## Evidence
- Support answered it nine times in November. Source: the inbox of support.

## Unknowns
- Whether the ones who do not write understand it.

## Success measure
At most three questions in a month.
`
export const SLICES = [
  {
    slug: 'month-names',
    start:
      'wl plan start month-names --type feat --in readable-invoices "The month of a date has its name."',
    spec: sliceSpec(
      'month-names',
      'The month of a date has its name',
      'Everybody reads the date of an invoice the same way.',
      'The month has its name — checked by test "the month has its name"',
    ),
    files: BUILT,
    message: 'feat(dates): name the month',
  },
  {
    slug: 'total-first',
    start:
      'wl plan start total-first --type feat --in readable-invoices "The total is the first line of an invoice."',
    spec: sliceSpec(
      'total-first',
      'The total is the first line of an invoice',
      'What somebody has to pay is the first thing that they read.',
      'The total is the first line — checked by test "the total is first"',
    ),
    files: {
      'invoice.js': `// Writes an invoice, one line for each part.
const written = require('./dates.js')
module.exports = ({ day, total }) => [total, written(day)]
`,
      'invoice.test.js': `const { test } = require('node:test')
const assert = require('node:assert/strict')
const invoice = require('./invoice.js')

test('the total is first', () => assert.equal(invoice({ day: '2026-12-07', total: '12 €' })[0], '12 €'))
`,
    },
    message: 'feat(invoice): write the total first',
  },
  {
    slug: 'plain-words',
    start:
      'wl plan start plain-words --type docs --in readable-invoices "The help explains each word of an invoice."',
    spec: sliceSpec(
      'plain-words',
      'The help explains each word of an invoice',
      'Whoever does not know a word finds it in the help.',
      'The help says what the total is — checked by command "grep -q Total help.md"',
    ),
    files: { 'help.md': '# Your invoice\n\n**Total** is what you have to pay, with taxes.\n' },
    message: 'docs(help): explain the words of an invoice',
  },
] as const

/** The story of the full flow: the test of the second criterion forgets a case, and a reader tries it. */
const named = (without: string) =>
  AFTER.replace('(day) => {\n', `(day) => {\n  if (${without}) return 'No date'\n`)
const NAMED = `${BUILT['dates.test.js']}test('a missing date says so', () => assert.equal(written(undefined), 'No date'))
`
const slug = 'name-the-month'
const whole = changeOf(slug, 'Name the month of an invoice')
const FLOW_CHANGE = {
  ...whole,
  spec: whole.spec.replace(
    '\n## Out of scope',
    '- [ ] An invoice without a date says “No date” — checked by test "a missing date says so"\n\n## Out of scope',
  ),
  files: { 'dates.js': named('day === undefined'), 'dates.test.js': NAMED },
}
export const FULL_FLOW = {
  'change.json': FLOW_CHANGE,
  'corrected.json': {
    ...FLOW_CHANGE,
    files: {
      'dates.js': named('!day'),
      'dates.test.js': `${NAMED}test('an empty date says so', () => assert.equal(written(''), 'No date'))
`,
    },
  },
  'readers.json': {
    file: 'dates.js',
    wrong: 'day === undefined',
    criterion: 'without a date',
    met: { status: 'met', evidence: 'dates.js, line 5', example: '1 January' },
    failure: {
      status: 'not met',
      severity: 'important',
      location: 'dates.js:5',
      evidence: 'dates.js, line 5 only looks for a date that is missing',
      example: 'a date that is empty',
      command: `shown=$(node -p "require('./dates.js')('')"); echo "It shows: $shown"; test "$shown" = "No date"`,
    },
    judge: { scope: 'only', reason: 'An empty date is an invoice without a date.' },
    tests: {
      mistake: 'Writing the number of the month',
      evidence: 'Its test compares the whole text',
    },
  },
}
