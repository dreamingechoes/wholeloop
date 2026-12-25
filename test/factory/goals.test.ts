// The factory works for a goal that the person granted until its limits say so, after its queue (#606).

import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { readRun } from '../../src/state/store.js'
import { GOAL } from '../goal/fixture.js'
import { goalFactory } from './goals-fixture.js'

it.each([
  ['their number does not move enough', undefined],
  ['the build finds that nothing can help', 'build'],
  ['the plan finds that nothing can help', 'plan'],
])(
  'stops short of a goal when %s, and tells the person once',
  async (_, hopeless) => {
    const f = await goalFactory({ numbers: '411' })
    await f.scripted('config', 'set', 'limit', '1')
    f.git('commit', '--quiet', '-am', 'chore: one try')
    f.git('push', '--quiet', 'origin', 'main')
    await f.grant('--until', 'draft', '--goals', `${GOAL}=5`)
    if (hopeless) f.env.WHOLELOOP_TEST_HOPELESS = hopeless
    await f.watch([() => {}, () => {}, () => {}, f.stop], { args: ['--interval', '5'] })
    expect(f.attempts().map(({ phase, pr }) => [phase, pr])).toEqual([
      ['dropped', null],
      ['dropped', null],
    ])
    expect(f.goal()).toMatchObject({ phase: 'ended', ended: { reason: 'no progress' } })
    if (hopeless) expect(await f.says()).toContain('dropped: The text cannot be shorter.')
    const text = `Goal ${GOAL}: Ended with no progress. page-weight: 412 KB, from 412. The goal was at most 200. 2 of 5 attempts.`
    expect(f.sent().map(({ WHOLELOOP_NOTIFY_TEXT }) => WHOLELOOP_NOTIFY_TEXT)).toEqual([text])
  },
  60_000,
)

it('takes the queue first, and works for the goal beside it with a second lane', async () => {
  const f = await goalFactory({ queue: [QUEUE[0], QUEUE[1]] })
  await f.grant('--until', 'planned', '--goals', `${GOAL}=3`)
  const { report } = await f.watch([() => {}, f.stop], {
    args: ['--interval', '5', '--parallel', '2'],
  })
  // Two lanes share one goal, and only one attempt of it exists.
  expect(f.attempts()).toHaveLength(1)
  const at = (id: string) => {
    const { run } = report.items.find((item: { id: string }) => item.id === id)
    return Date.parse(readRun(f.store, run)[0]?.at ?? '')
  }
  expect(at(`goal/${GOAL}`)).toBeGreaterThanOrEqual(Math.max(at('31'), at('32')))
  // Neither a restart nor a new grant starts another while this one is on its way.
  await f.pass()
  await f.grant('--until', 'planned', '--goals', `${GOAL}=3`)
  await f.pass()
  expect(f.attempts()).toHaveLength(1)
}, 60_000)
