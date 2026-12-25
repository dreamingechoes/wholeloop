// Two items reach the integration branch with nobody typing, after a review by angles.
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { granted } from './held-ready-fixture.js'

const [first, second] = QUEUE

it('goes on to the integration branch, and starts each item from the one before it', async () => {
  const f = await granted(
    [first, second] as never,
    ...['--until', 'integrated', '--integration', 'review/queue'],
    ...['--points', 'spec,result,ready,integrate'],
  )
  const base = f.head()
  let looks = 0
  const host = () => {
    looks += 1
    if (looks > 1) f.host('pass')
  }
  await f.watch([f.stop], { args: ['--interval', '5'], host })
  const items = [first, second].map((item) => f.runFor(String(item?.number)))
  expect(items.map(({ integrated }) => integrated?.branch)).toEqual([
    'review/queue',
    'review/queue',
  ])
  expect(f.git('rev-parse', 'review/queue^')).toBe(items[0]?.commit)
  expect(f.git('rev-parse', 'review/queue')).toBe(items[1]?.commit)
  for (const item of items)
    expect(item.policyDecisions?.map(({ point, angles }) => [point, angles?.length])).toEqual([
      ['spec', undefined],
      ['ready', 2],
      ['integrate', 2],
    ])
  expect(f.head()).toBe(base)
  expect(looks).toBe(2)
  expect(f.sent()).toEqual([])
}, 30_000)
