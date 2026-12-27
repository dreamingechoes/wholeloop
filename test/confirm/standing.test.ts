// The word of the person counts for the files they saw, and says when a stopped run can go on.
import { expect, it } from 'vitest'
import { criteriaSettled, criteriaStop, personCriteria } from '../../src/confirm/standing.js'
import type { RunState } from '../../src/state/run-state.js'

const ABOVE = 'The box is above the list — checked by the person'
const PRICE = `It says "$5" and isn't cut — checked by the person, on a phone`
const spec = `## Acceptance criteria\n- [ ] A search finds a title — checked by test "finds"\n- [ ] ${ABOVE}\n- [ ] ${PRICE}\n`
type Said = [line: string, met: boolean, tree?: string]
const run = (...said: Said[]) =>
  ({
    lastCheck: {
      passed: true,
      tree: 'before',
      after: 'checked',
      criteria: [
        { text: 'A search finds a title', status: 'passed', evidence: '' },
        { text: 'The box is above the list', status: 'person', evidence: '' },
        { text: `It says "$5" and isn't cut`, status: 'person', evidence: '' },
      ],
    },
    confirmations: said.map(([criterion, met, tree]) => ({
      ...{ criterion, met, note: 'Seen.', evidence: 'checked by the person', heard: 'yes' },
      ...(tree ? { tree } : {}),
    })),
  }) as unknown as RunState

it.each([
  ['nothing', [], [undefined, undefined]],
  [
    'both on these files',
    [
      [ABOVE, true, 'checked'],
      [PRICE, true, 'before'],
    ],
    [true, true],
  ],
  ['one of them not met', [[ABOVE, false, 'checked']], [false, undefined]],
  ['other files', [[ABOVE, true, 'older']], [undefined, undefined]],
  ['no files, as in an older record', [[ABOVE, true]], [undefined, undefined]],
] as [string, Said[], (boolean | undefined)[]][])('reads %s', (_, said, expected) => {
  expect(personCriteria(run(...said), spec).map(({ met }) => met)).toEqual(expected)
})

it('gives a command that a shell reads as it is, and nothing once all are met', () => {
  const stop = criteriaStop('search', personCriteria(run([ABOVE, true, 'checked']), spec))
  expect(stop?.next).toBe(
    `wl confirm search 'It says "$5" and isn'\\''t cut — checked by the person, on a phone' --note "<what you saw>" (with --not-met when it is not)`,
  )
  const met = run([ABOVE, true, 'checked'], [PRICE, true, 'checked'])
  expect(criteriaStop('search', personCriteria(met, spec))).toBeNull()
})

const open = [{ criterion: ABOVE }, { criterion: PRICE }]
const unmet = [{ criterion: ABOVE, met: false }]
it.each([
  ['nobody looked', open, [], false],
  ['one is left', open, [[ABOVE, true, 'checked']], false],
  [
    'all are met',
    open,
    [
      [ABOVE, true, 'checked'],
      [PRICE, true, 'checked'],
    ],
    true,
  ],
  // What is not met needs a change, so the others can wait.
  ['one is not met', open, [[ABOVE, false, 'checked']], true],
  ['it already stopped for that', unmet, [[ABOVE, false, 'checked']], false],
  ['the person looked again', unmet, [[ABOVE, true, 'checked']], true],
] as [string, typeof open, Said[], boolean][])(
  'knows whether to go on when %s',
  (_, criteria, said, on) => {
    const stop = { reason: 'person', message: '', next: '', criteria } as const
    expect(criteriaSettled(run(...said), stop as never)).toBe(on)
  },
)
