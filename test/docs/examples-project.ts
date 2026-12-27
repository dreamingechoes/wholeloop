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
