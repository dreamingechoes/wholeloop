// A draft that a policy will mark ready waits for its host, and for what only the person can see.
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { told } from '../review/angles-fixture.js'
import { granted, READY } from './held-ready-fixture.js'

const [first] = QUEUE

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
