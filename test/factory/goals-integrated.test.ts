// A goal that the factory reaches on the integration branch, with nobody there (#606).

import { expect, it } from 'vitest'
import { GOAL } from '../goal/fixture.js'
import { goalFactory } from './goals-fixture.js'

const REVIEWED = {
  'review-model': 'fixture/reader',
  'review-minimum': '10',
  'review-rounds': '1',
  'review-angles': 'correctness,tests',
}
const pass = {
  ...{ name: 'test-linux', workflow: 'Fixture CI', state: 'PASS', bucket: 'pass', required: true },
  link: 'https://github.com/example/fixture/actions/runs/1/job/1',
}

it('reaches the goal with nobody there, on the integration branch, and stops', async () => {
  const f = await goalFactory({ settings: REVIEWED })
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--review',
      'angles',
      '--runs',
      '4',
      '--hours',
      '1,4',
    ],
    ...['--until', 'integrated', '--integration', 'review/goal'],
    ...['--points', 'spec,result,ready,integrate', '--goals', `${GOAL}=3`],
  )
  f.host({ nextChecks: [pass] })
  const base = f.head()
  const { report } = await f.watch([() => {}, () => {}, f.stop], { args: ['--interval', '5'] })
  const attempts = f.attempts()
  expect(attempts.map(({ integrated }) => integrated?.branch)).toEqual([
    'review/goal',
    'review/goal',
  ])
  expect(f.goal()).toMatchObject({ phase: 'ended', ended: { reason: 'met' } })
  expect(await f.says()).toContain('Met. page-weight: 190 KB, from 412.')
  expect(f.head()).toBe(base)
  expect(await f.scripted('factory', 'report')).toContain(`For the goal ${GOAL}: 300 → 190 KB.`)
  expect(await f.scripted('status')).toContain(`goal ${GOAL}, 300 → 190 KB`)
  expect(report.items.map(({ goal }: { goal: object }) => goal)).toContainEqual({
    ...{ run: f.goal()?.id, slug: GOAL },
    ...{ before: { value: 300, unit: 'KB' }, after: { value: 190, unit: 'KB' } },
  })
  expect(f.sent().map(({ WHOLELOOP_NOTIFY_TEXT }) => WHOLELOOP_NOTIFY_TEXT)).toEqual([
    `Goal ${GOAL}: Met. page-weight: 190 KB, from 412. The goal was at most 200. 2 of 5 attempts.`,
  ])
})
