// What a later round of a plan with a minimum reads, and what it can still hold back (#566).
import { expect, it } from 'vitest'
import { SPEC } from '../helpers/flow.js'
import { heard, told } from '../review/angles-fixture.js'
import { approve, FOUND, gated, NO, REVIEW, rounds, started, write, YES } from './held-fixture.js'

const LATE = {
  level: 'important',
  file: 'spec.md',
  line: 2,
  note: 'The name is not the one asked for.',
}
const SMALL = { level: 'minor', file: 'spec.md', line: 2, note: 'It could be shorter.' }
const corrected = SPEC.replace('repeated spaces.', 'two or more spaces in a row.')
const plan = (late: object, scope: object[][]) =>
  told({
    criteria: {
      rounds: [
        [FOUND, SMALL],
        [late, SMALL],
      ],
    },
    'criteria/refute': { verdictRounds: [YES, { 1: NO }] },
    scope: { rounds: scope },
  })

it('keeps what comes late apart, and shows it to who approves', async () => {
  const f = await gated()
  await started(f)
  const env = plan(LATE, [[], []])
  const first = await f.text(REVIEW, env)
  expect(first).toContain(`- spec.md:2 (criteria): ${SMALL.note}`)
  await write(f, corrected)
  const second = await f.text(REVIEW, env)
  expect(second).toContain('Every angle reached the minimum of 10.')
  expect(second).toContain('Found late, in a part that had been read.')
  expect(second).toContain(LATE.note)
  expect(rounds(f)[1]).toMatchObject({ passed: true, findings: [] })
  expect(rounds(f)[1]?.aside).toContainEqual({
    ...{ ...LATE, angle: 'criteria', why: 'apart', late: true },
  })
  const scope = heard(f).filter(({ angle }) => angle === 'scope')
  expect(scope).toHaveLength(2)
  expect(scope[1].prompt).toContain('since-scope.diff has only what is different since then')
  expect((await approve(f)).code).toBe(0)
})

it('holds the plan back for what the correction causes, and leaves the others waiting', async () => {
  const f = await gated()
  await started(f)
  await f.invoke(['config', 'set', 'plan-rounds', '3', '--user'])
  const env = plan({ ...LATE, because: 'The new words need another name.' }, [[], []])
  await f.invoke(REVIEW, env)
  await write(f, corrected)
  const { code, result } = await f.invoke(REVIEW, env)
  expect(code).toBe(1)
  expect(result.reviews.reviews[1]).toMatchObject({
    scores: [{ score: 8 }, { score: 10, waits: true }],
    findings: [{ note: LATE.note }],
  })
  expect(heard(f).filter(({ angle }) => angle === 'scope')).toHaveLength(1)
})
