// An item goes from the queue to a ready pull request with nobody typing: a review by angles is all
// that a policy needs when the person granted it, and what does not reach the minimum stays apart.
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { told } from '../review/angles-fixture.js'
import { granted, READY } from './held-ready-fixture.js'

const FOUND = { level: 'serious', file: 'titles.js', line: 1, note: 'A tab is not a space here.' }
const [first, second] = QUEUE

it.concurrent('makes one item ready after the checks of its host, and parks the one that did not pass', async () => {
  const f = await granted([first, second] as never, ...READY)
  // A model can leave the option out. The decision is still the policy's, and never the person's.
  f.env.WL_TEST_RUN_FORGETS_BY = '1'
  // The second review is of the second item, and what it finds stays.
  Object.assign(
    f.env,
    told({
      correctness: { rounds: [[], [FOUND]] },
      'correctness/refute': { verdicts: { 1: ['confirmed', 'It happens.'] } },
    }),
  )
  const done = String(first?.number)
  const parked = String(second?.number)
  const count = (type: string) =>
    f.events(f.runFor(done).slug).filter((event) => event.type === type).length
  const result = await f.watch(
    [
      () => {
        // The draft is open and its host still works on it, so nobody has to know.
        expect(f.runFor(done)).toMatchObject({ phase: 'in review', headless: {} })
        expect(f.runFor(done).headless?.stop).toMatchObject({ reason: 'endpoint', waiting: true })
        expect(f.runFor(done).ready).toBeFalsy()
        expect(f.runFor(parked).headless?.stop).toMatchObject({ reason: 'person', held: true })
        expect(f.sent()).toHaveLength(1)
      },
      () => {
        expect(count('headless.started')).toBe(1)
        f.host('pass')
      },
      f.stop,
    ],
    { args: ['--interval', '5'] },
  )
  expect(result.code, result.text).toBe(0)
  const item = f.runFor(done)
  expect(item.ready).toBeTruthy()
  expect(item.review).toBeUndefined()
  expect(item.policyDecisions?.map(({ point }) => point)).toEqual(['spec', 'ready'])
  expect(item.policyDecisions?.at(-1)).toMatchObject({ point: 'ready', angles: [10, 10] })
  const id = item.policyDecisions?.at(-1)?.id
  expect(await f.scripted('status')).toContain(
    `ready decided by policy ${id}, review by angles 10, 10`,
  )
  const said = `ready decided by policy ${id}. Review by angles 10, 10, minimum 10. No person read the change.`
  expect(await f.scripted('policy', 'report')).toContain(said)
  expect(await f.scripted('factory', 'report')).toContain(said)
  expect(f.runFor(parked)).toMatchObject({ phase: 'building' })
  expect(f.sent()).toHaveLength(1)
}, 30_000)

it.concurrent('goes on to the integration branch', async () => {
  const f = await granted(
    [first] as never,
    ...['--until', 'integrated', '--integration', 'review/queue'],
    ...['--points', 'spec,result,ready,integrate'],
  )
  const base = f.head()
  await f.watch([f.stop], { args: ['--interval', '5'], host: () => f.host('pass') })
  const item = f.runFor(String(first?.number))
  expect(item.integrated).toMatchObject({ branch: 'review/queue' })
  expect(item.policyDecisions?.map(({ point, angles }) => [point, angles?.length])).toEqual([
    ['spec', undefined],
    ['ready', 2],
    ['integrate', 2],
  ])
  expect(f.git('rev-parse', 'review/queue')).toBe(item.commit)
  expect(f.head()).toBe(base)
  expect(f.sent()).toEqual([])
}, 30_000)

it.concurrent('starts each item from the one before it, although its checks take a while', async () => {
  const f = await granted(
    [first, second] as never,
    ...['--until', 'integrated', '--integration', 'review/queue'],
    ...['--points', 'spec,result,ready,integrate'],
  )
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
  expect(looks).toBe(2)
  expect(f.sent()).toEqual([])
}, 30_000)
