// An item goes from the queue to a ready pull request with nobody typing: a review by angles is all
// that a policy needs when the person granted it, and what does not reach the minimum stays apart.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { told } from '../review/angles-fixture.js'
import { watchFixture } from './watch-fixture.js'

const FOUND = { level: 'serious', file: 'titles.js', line: 1, note: 'A tab is not a space here.' }
const [first, second] = QUEUE
const check = (bucket: 'pending' | 'pass') => ({
  ...{ name: 'test-linux', workflow: 'Fixture CI', state: bucket.toUpperCase(), bucket },
  ...{ required: true, link: 'https://github.com/example/fixture/actions/runs/1/job/1' },
})

async function granted(queue: (typeof QUEUE)[number][], ...policy: string[]) {
  const f = watchFixture()
  await configureFactory(f, queue)
  await f.notifier()
  for (const [key, value] of [
    ['review-model', 'fixture/reader'],
    ['review-minimum', '10'],
    ['review-rounds', '1'],
    ['review-angles', 'correctness,tests'],
  ] as const)
    await f.scripted('config', 'set', key, value, '--user')
  await f.scripted(
    ...['policy', 'grant', '--review', 'angles', '--runs', '4', '--hours', '1,2'],
    ...['--paths', 'titles.js,titles.test.js', ...policy],
  )
  const file = join(f.project, '..', 'feedback.json')
  f.env.WL_SMOKE_FEEDBACK = file
  const host = (bucket: 'pending' | 'pass') =>
    writeFileSync(file, JSON.stringify({ nextChecks: [check(bucket)] }))
  host('pending')
  return { ...f, host }
}
const READY = ['--until', 'ready', '--points', 'spec,result,ready']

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
  await f.watch([() => f.host('pass'), f.stop], { args: ['--interval', '5'] })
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

it.concurrent('waits in wl run for the checks of the host', async () => {
  const f = await granted([first] as never, ...READY)
  await f.command(['factory', '--client', 'opencode', '--json'])
  const { slug } = f.runFor(String(first?.number))
  let now = Date.now()
  const waits: number[] = []
  const clock = {
    now: () => now,
    async sleep(until: number) {
      waits.push(until - now)
      now = until
      if (waits.length === 2) f.host('pass')
    },
  }
  const io = { ...memoryIo(f.project, f.env), clock }
  const code = await run(['run', slug, '--client', 'opencode', '--json'], io)
  const report = JSON.parse(io.stdout.join(''))
  expect(code, JSON.stringify(report.stop)).toBe(0)
  expect(report.endpoint).toBe('ready')
  expect(waits).toEqual([15_000, 15_000])
  expect(io.stderr.join('\n')).toContain('The draft waits for a check of its host: test-linux.')
}, 30_000)

it.concurrent('leaves a draft until the person said that what only they can see is met', async () => {
  const seen = 'The titles read well — checked by the person'
  const item = { ...first, body: `${first?.body}- [ ] ${seen}\n` }
  const f = await granted([item] as never, ...READY)
  Object.assign(f.env, told({ correctness: { rounds: [[], []] } }))
  f.host('pass')
  const id = String(first?.number)
  const result = await f.watch(
    [
      async () => {
        const { slug, pr, ready, headless } = f.runFor(id)
        expect(pr?.url).toBeTruthy()
        expect(ready).toBeFalsy()
        expect(headless?.stop).toMatchObject({
          step: 'pull request',
          criteria: [{ criterion: seen }],
        })
        await f.scripted('confirm', slug, seen, '--note', 'They do.')
      },
      () => {},
      f.stop,
    ],
    { args: ['--interval', '5'] },
  )
  expect(result.code, result.text).toBe(0)
  const run = f.runFor(id)
  expect(run.ready, JSON.stringify(run.headless?.stop)).toBeTruthy()
  expect(run.policyDecisions?.at(-1)).toMatchObject({ point: 'ready', angles: [10, 10] })
}, 30_000)
