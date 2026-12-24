// What wl plan check prints for the person to approve, so the session need not repeat it (#294).
import { describe, expect, it } from 'vitest'
import { approvalLines, approvalOf } from '../../src/plan/approval.js'

const spec = (context: string, questions = '') => `---
slug: tidy-titles
type: fix
---
# Tidy titles

## Goal
Titles never contain
repeated spaces.

## Context
${context}

## Acceptance criteria
- [ ] 'a  b' becomes 'a b' — checked by test "collapses spaces"
- [ ] The list page shows tidy titles — checked by the person

## Checks
npm test

## Open questions
${questions}
`

describe('approvalOf', () => {
  it.each([
    ['Titles are trimmed today.', '', [], []],
    [
      'Titles are trimmed today.\n- Assumption for the build to check first: the feed reuses them.',
      '',
      ['Assumption for the build to check first: the feed reuses them.'],
      [],
    ],
    [
      'We assume the feed reuses them. The sidebar was not traced.',
      '- Should tabs collapse too?',
      ['We assume the feed reuses them. The sidebar was not traced.'],
      ['Should tabs collapse too?'],
    ],
  ])('reads %j', (context, questions, assumptions, open) => {
    expect(approvalOf(spec(context, questions), 'spec.md')).toEqual({
      file: 'spec.md',
      goal: 'Titles never contain repeated spaces.',
      criteria: [
        `'a  b' becomes 'a b' — checked by test "collapses spaces"`,
        'The list page shows tidy titles — checked by the person',
      ],
      assumptions,
      questions: open,
    })
  })

  it('prints the criteria numbered, and leaves out empty lists', () => {
    expect(approvalLines(approvalOf(spec('Plain.'), 'spec.md'))).toEqual([
      'To approve: spec.md',
      'Goal: Titles never contain repeated spaces.',
      'Criteria:',
      `1. 'a  b' becomes 'a b' — checked by test "collapses spaces"`,
      '2. The list page shows tidy titles — checked by the person',
    ])
    expect(
      approvalLines(approvalOf(spec('We assumed it.', '- Tabs?'), 'spec.md')).slice(-4),
    ).toEqual(['Assumptions:', '- We assumed it.', 'Open questions:', '- Tabs?'])
  })
})

it.each([
  [
    '402 visitors, 647 page views = 1.61 page views per visitor',
    'visits: 1.61 page views per visitor',
  ],
  ['402 visitors, 647 page views', 'Metric visits: name one baseline number'],
] as const)('shows which plan baseline to use from %s', (cell, line) => {
  const text = `# Visits
## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| visits | adoption | ${cell} (declared 2026-12-01 · dashboard) | up 20% | person | week | Friday |
`
  expect(approvalLines(approvalOf(text, 'initiative.md')).join('\n')).toContain(line)
})

it('names the targets that no reading could be compared with', () => {
  const plan = (target: string) => `# Visits
## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| visits | adoption | 5 (declared 2026-12-01 · dashboard) | ${target} | person | week | Friday |
`
  const lines = (target: string) => approvalLines(approvalOf(plan(target), 'initiative.md'))
  expect(lines('much higher').join('\n')).toContain(
    'Targets:\n- visits: wl cannot read "much higher", so only a person can judge it. It reads at least 30%',
  )
  expect(lines('at least +20% relative at full exposure')).not.toContain('Targets:')
})
