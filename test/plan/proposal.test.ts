// Who wrote a criterion and who accepted it comes from the record, and never from the session (#546).
import { describe, expect, it } from 'vitest'
import {
  agreedLines,
  agreedOn,
  answerTo,
  proposalOf,
  proposalStop,
  proposedIn,
  unaccepted,
} from '../../src/plan/proposal.js'
import { parseSpec } from '../../src/plan/spec.js'
import type { RunEvent } from '../../src/state/events.js'

const spec = (...criteria: string[]) =>
  parseSpec(
    `# Titles\n\n## Acceptance criteria\n${criteria.map((line) => `- [ ] ${line}`).join('\n')}\n`,
  )
const [TRIM, COLUMNS, STORED] = [
  'Spaces collapse — checked by test "spaces"',
  'Other columns stay — checked by test "columns"',
  'Stored titles stay — checked by test "stored"',
]
const started = { type: 'plan.started', criteria: 'proposed' }
const checked = (...proposed: string[]) => ({ type: 'plan.checked', proposed })
const stopped = (proposal?: string) => ({ type: 'headless.stopped', stop: { proposal } })
const replied = (text: string) => ({ type: 'headless.replied', text })
const log = (...events: object[]) => events as unknown as RunEvent[]

describe('the words of the person', () => {
  it.each([
    ['yes', 'accepted', 'changes'],
    ['Sí.', 'accepted', 'changes'],
    [' approve ', 'accepted', 'changes'],
    ['no', 'refused', 'changes'],
    ['yes, and the stored titles too', 'changes', 'changes'],
    ['No, only new titles', 'changes', 'changes'],
  ])('reads %j', (text, alone, asked) => {
    expect(answerTo(text, false)).toBe(alone)
    // It can be the answer to the question, so it accepts nothing.
    expect(answerTo(text, true)).toBe(asked)
  })
})

describe('what nobody accepted yet', () => {
  it.each([
    ['nothing was shown', [checked(TRIM)], [TRIM, COLUMNS]],
    ['a yes', [checked(TRIM, COLUMNS), stopped('open'), replied('yes')], []],
    ['a yes to other criteria', [checked(TRIM), stopped('open'), replied('yes')], [COLUMNS]],
    [
      'a yes to a question',
      [checked(TRIM, COLUMNS), stopped('question'), replied('yes')],
      [TRIM, COLUMNS],
    ],
    [
      'a yes to something else',
      [checked(TRIM, COLUMNS), stopped(), replied('yes')],
      [TRIM, COLUMNS],
    ],
    ['an approval', [{ type: 'plan.approved', criteria: { lines: [{ text: TRIM }] } }], [COLUMNS]],
  ])('%s', (_name, events, left) => {
    expect(unaccepted(log(started, ...events), spec(TRIM, COLUMNS))).toEqual(left)
  })

  it('is nothing for a task that has its own', () => {
    const events = log({ type: 'plan.started' }, checked(TRIM))
    expect(proposalOf(events)).toBeNull()
    expect(unaccepted(events, spec(TRIM))).toEqual([])
    expect(agreedOn(events, spec(TRIM), 'policy')).toBeUndefined()
  })
})

it('says which criteria come from an answer, and who accepted them all', () => {
  const events = log(
    ...[started, checked(TRIM, COLUMNS), stopped('question'), replied('Not the stored ones')],
    checked(TRIM, STORED),
  )
  const agreed = agreedOn(events, spec(TRIM, STORED), 'policy')
  expect(agreed && agreedLines(agreed)).toEqual([
    'The task had no acceptance criteria. wl proposed 2, and a policy accepted them after their review, and no person did.',
    '- Spaces collapse',
    '- Stored titles stay (from an answer of the person)',
  ])
  const yes = log(...events, stopped('open'), replied('yes'))
  // The policy only goes on with what the person said.
  expect(agreedOn(yes, spec(TRIM, STORED), 'policy')?.accepted).toBe('person')
  expect(agreedLines({})).toEqual([
    'The task had no acceptance criteria. wl proposed them, and nobody accepted them yet.',
  ])
})

it('reads what a plan assumes and asks as one line each', () => {
  const text = `# Titles

## Assumptions
- Assumed: a tab counts
  as a space.
- Stored titles stay.

## Open questions
1. Which columns:
   one or all?
2. When?
`
  expect(proposedIn(parseSpec(text))).toMatchObject({
    assumed: ['a tab counts as a space.', 'Stored titles stay.'],
    questions: ['Which columns: one or all?', 'When?'],
  })
})

it('asks about each criterion without how it is checked', () => {
  const { message } = proposalStop(
    { slug: 'titles', tracker: { id: '1', title: 'Double spaces', body: '', url: '' } },
    { criteria: [TRIM], questions: ['And the stored ones?'], assumed: ['A tab is a space.'] },
  )
  expect(message.split('\n')).toEqual([
    'Are these the criteria of “Double spaces”?',
    '- Spaces collapse',
    'Assumed: A tab is a space.',
    'Not clear: And the stored ones?',
  ])
})
