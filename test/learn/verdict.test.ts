// The numbers of a release decide by a rule, and what is not known goes to the person (#648).
import { expect, it } from 'vitest'
import { type Verdict, verdictOf } from '../../src/learn/verdict.js'

type Given = Parameters<typeof verdictOf>[0]
type Row = Given['impact'][number]
type Check = Given['success'][number]
const baseline = { value: 10, state: 'value', evidence: 'observed' } as unknown as Row['baseline']
const row = (over: Partial<Row> = {}): Row => ({
  ...{ metric: 'signups', kind: 'adoption', baseline, value: 12, state: 'value', change: 20 },
  ...{ target: 'at least 12', met: true, evidence: 'observed', channel: 'command' },
  ...over,
})
const errors = (over: Partial<Row> = {}) =>
  row({ metric: 'errors', kind: 'guardrail', value: 1, target: 'at most 5%', ...over })
const check = (status: string, text = 'The page opens') => ({ text, status }) as unknown as Check
const missed = { value: 11, met: false }

it.each<[string, Row[], Check[], Verdict]>([
  [
    'every measure reached it',
    [row(), errors()],
    [],
    { decision: 'keep', evidence: expect.stringContaining('signups is 12, from 10, with target') },
  ],
  [
    'a check with a command passed',
    [],
    [check('passed')],
    { decision: 'keep', evidence: 'It did what it was for: "The page opens".' },
  ],
  [
    'a measure missed it',
    [row(missed), errors()],
    [],
    { decision: 'iterate', evidence: expect.stringContaining('signups is 11, from 10') },
  ],
  [
    'a check failed',
    [row()],
    [check('failed')],
    { decision: 'iterate', evidence: expect.stringContaining('"The page opens"') },
  ],
  [
    'a guardrail is crossed, also when the measure reached it',
    [row(), errors({ value: 9, met: false })],
    [],
    { decision: 'remove', evidence: expect.stringContaining('errors is 9') },
  ],
  [
    'a number is missing, also when a guardrail is crossed',
    [row({ value: null, state: 'no data yet', met: null }), errors({ met: false })],
    [],
    { person: 'signups has no data' },
  ],
  [
    'there is nothing to compare with',
    [row({ baseline: null, met: null, target: '+10%' })],
    [],
    { person: 'signups has no baseline' },
  ],
  [
    'a person gave the number',
    [row({ channel: 'person', evidence: 'declared by the person' })],
    [],
    { person: 'signups needs a person to read it' },
  ],
  [
    'a check needs a person',
    [row()],
    [check('unverified')],
    { person: '"The page opens" needs a person' },
  ],
  [
    'a check that names a metric failed',
    [row(), errors()],
    [check('failed', 'The page of signups opens')],
    { decision: 'iterate', evidence: expect.stringContaining('"The page of signups opens"') },
  ],
  [
    'one of several checks failed, and says which',
    [row()],
    [check('passed'), check('failed', 'signups are sent')],
    { decision: 'iterate', evidence: 'It did not reach what it was for: "signups are sent".' },
  ],
  ...['unverified', 'person', 'not run'].map((status): [string, Row[], Check[], Verdict] => [
    `a check that names a metric is ${status}`,
    [row()],
    [check(status, 'The team likes signups')],
    { person: '"The team likes signups" needs a person' },
  ]),
  [
    'a guardrail is crossed and a check that names it failed',
    [row(), errors({ value: 9, met: false })],
    [check('failed', 'errors stay low')],
    { decision: 'remove', evidence: expect.stringContaining('errors is 9') },
  ],
  [
    'a check that names a metric passed',
    [row()],
    [check('passed', 'signups reach 12')],
    { decision: 'keep', evidence: expect.stringContaining('; "signups reach 12".') },
  ],
  ['nothing was planned', [], [], { person: 'its plan has nothing that wl can measure' }],
])('decides when %s', (_name, impact, success, verdict) => {
  expect(verdictOf({ impact, success })).toEqual(verdict)
})
