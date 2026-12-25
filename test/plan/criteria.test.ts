import { describe, expect, it } from 'vitest'
import { type Criterion, parseCriterion } from '../../src/plan/criteria.js'
import { approvalProblems, parseSpec } from '../../src/plan/spec.js'

describe('parseCriterion', () => {
  it.each<[string, Criterion | null]>([
    [
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      { text: "'a  b' becomes 'a b'", checks: [{ kind: 'test', name: 'collapses spaces' }] },
    ],
    [
      'Typecheck passes — checked by command `npx tsc --noEmit`',
      { text: 'Typecheck passes', checks: [{ kind: 'command', command: 'npx tsc --noEmit' }] },
    ],
    [
      'data is never tracked - checked by command "git check-ignore data/transactions.json".',
      {
        text: 'data is never tracked',
        checks: [{ kind: 'command', command: 'git check-ignore data/transactions.json' }],
      },
    ],
    [
      'It reads well — checked by the person',
      { text: 'It reads well', checks: [{ kind: 'person', detail: '' }] },
    ],
    [
      'It fits on one line — checked by the person at 375px and 768px widths.',
      {
        text: 'It fits on one line',
        checks: [{ kind: 'person', detail: 'at 375px and 768px widths' }],
      },
    ],
    [
      'Same value as the post page — checked by command "node verify.js" and by the person, on one short post',
      {
        text: 'Same value as the post page',
        checks: [
          { kind: 'command', command: 'node verify.js' },
          { kind: 'person', detail: 'on one short post' },
        ],
      },
    ],
    [
      'Fast — checked by the person and test "fast"',
      {
        text: 'Fast',
        checks: [
          { kind: 'person', detail: '' },
          { kind: 'test', name: 'fast' },
        ],
      },
    ],
    ['No check at all', null],
    ['Works — checked by npm test', null],
    ['Works — checked by typecheck and by the person', null],
    ['Works — checked by test collapses', null],
    ['Works — checked by test ""', null],
    ['Works — checked by test "a" or the person', null],
    ['Works — checked by command "npm test" extra words', null],
  ])('%j', (line, expected) => {
    expect(parseCriterion(line)).toEqual(expected)
  })
})

const spec = (criteria: string, extra = '') =>
  parseSpec(`---
slug: tidy-titles
type: fix
status: draft
---
# Tidy titles

## Goal
Titles never repeat spaces.

## Acceptance criteria
${criteria}

## Checks
npm test
${extra}`)

describe('several checks on one line (#268)', () => {
  const command = (value: string) => ({ kind: 'command' as const, command: value })
  it.each<[string, string, Criterion['checks']]>([
    ['joined', 'Shows — checked by command "a" and command "b"', [command('a'), command('b')]],
    [
      'repeated',
      'Shows — checked by command "a" and checked by command "b"',
      [command('a'), command('b')],
    ],
    [
      'repeated three times',
      'Shows — checked by command "a" and checked by test "t" and checked by command `b`',
      [command('a'), { kind: 'test', name: 't' }, command('b')],
    ],
    [
      'a person, then a command',
      'Shows — checked by the person at 375px and checked by command "a"',
      [{ kind: 'person', detail: 'at 375px' }, command('a')],
    ],
    [
      'a command, then a person',
      'Shows — checked by command "a" and checked by the person in dark mode',
      [command('a'), { kind: 'person', detail: 'in dark mode' }],
    ],
  ])('reads %s forms as the same checks', (_name, line, checks) => {
    expect(parseCriterion(line)).toEqual({ text: 'Shows', checks })
  })

  it('keeps prose that says "checked by" as text', () => {
    expect(parseCriterion('Every form is checked by the server — checked by command "a"')).toEqual({
      text: 'Every form is checked by the server',
      checks: [command('a')],
    })
  })
})

describe('approval of criteria', () => {
  const test = '- [ ] Collapses spaces — checked by test "collapses spaces"'

  it.each([
    [
      'a code span that looks like a placeholder',
      `${test}\n- [ ] The date stays in its \`<time>\` element — checked by the person`,
      [],
    ],
    [
      'two criteria joined on one line',
      `${test}\n- [ ] Stacks at xl — checked by the person at 1280px width- [ ] Never shows 0 — checked by the person`,
      ['Acceptance criterion 2 holds two criteria on one line. Put each on its own line.'],
    ],
    [
      'a criterion without a recognised check',
      `${test}\n- [ ] Lint passes — checked by lint`,
      [
        'Acceptance criterion 2 does not end with a recognised check. End it with — checked by test "<name>", — checked by command "<command>", — checked by app command "<command>" or — checked by the person, joined by "and" when there are several.',
      ],
    ],
    [
      'a check left in the text',
      `${test}\n- [ ] Shows — checked by command "a" checked by command "b"`,
      [
        'Acceptance criterion 2 has a check in its text that wl would never run. Join every check at the end with "and", such as — checked by command "a" and command "b".',
      ],
    ],
    [
      'only criteria checked by the person',
      '- [ ] Reads well — checked by the person\n- [ ] Looks right — checked by the person in dark mode',
      [
        'Every criterion is checked by the person. Check at least one with a test or a command, such as — checked by command "<command>".',
      ],
    ],
    [
      'more than seven criteria',
      Array.from(
        { length: 8 },
        (_, index) => `- [ ] Case ${index} — checked by test "case ${index}"`,
      ).join('\n'),
      [
        'There are 8 acceptance criteria. Keep it to 7 at most, or split the work into smaller specs.',
      ],
    ],
  ])('%s', (_name, criteria, problems) => {
    expect(approvalProblems(spec(criteria))).toEqual(problems)
  })

  it('reports a Success check left in the text (#268)', () => {
    expect(
      approvalProblems(
        spec(test, '\n## Success\n- [ ] Answers — checked by command "a" checked by command "b"\n'),
      ),
    ).toEqual([
      'Success check 1 has a check in its text that wl would never run. Join every check at the end with "and", such as — checked by command "a" and command "b".',
    ])
  })

  it('reports a repository where wl has no check to run', () => {
    expect(approvalProblems(spec(test), false)).toEqual([
      'wl has no check to run in this repository. Ask the person which command proves a change works, then declare it with wl config add-check <name> "<command>".',
    ])
  })

  it('still reports a real placeholder outside code spans', () => {
    expect(
      approvalProblems(spec(`${test}\n- [ ] Shows <date> first — checked by the person`)),
    ).toEqual([
      'Acceptance criteria still contains a <placeholder>: "- [ ] Shows <date> first — checked by the person". Text meant literally goes in backticks.',
    ])
  })
})
