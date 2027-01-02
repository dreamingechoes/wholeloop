// A run that the end of a day left half done goes on by itself, and nobody is told about it (#568).
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { nextUtcDay } from '../../src/shared/clock.js'
import { appendEvent } from '../../src/state/store.js'
import { watchFixture } from './watch-fixture.js'

const [task] = QUEUE
const id = String(task?.number)
const grant = [
  ...[
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--until',
    'planned',
    '--runs',
    '3',
  ],
  ...['--hours', '0.5,1'],
]
let f: ReturnType<typeof watchFixture>
beforeEach(async () => {
  f = watchFixture()
  await configureFactory(f, [task])
  await f.notifier()
})

/** Other work leaves one token of the day, so the next run stops half done. */
async function busyDay() {
  await f.scripted(...grant, '--tokens', '1000,1000')
  const add = (event: Parameters<typeof appendEvent>[3]) =>
    appendEvent(f.store, 'earlier-work-fixture', f.project, event)
  add({ type: 'plan.started', slug: 'earlier-work', workType: 'fix', idea: 'Earlier work' })
  add({ type: 'headless.started', client: 'opencode', model: null })
  add({
    type: 'headless.turn',
    turn: { step: 'plan', at: new Date().toISOString(), seconds: 1, tokens: 999, recorded: [] },
  })
}
// Only the watch has the clock of a test. For its client this is still the same day.
const quietDay = () => rmSync(join(f.store, 'runs', 'earlier-work-fixture'), { recursive: true })

it('goes on at the next UTC day with a run that used what was left of this one', async () => {
  await busyDay()
  const start = Date.now()
  const midnight = new Date(nextUtcDay(start)).toISOString()
  let shown = ''
  let report = ''
  const result = await f.watch(
    [
      async () => {
        const { stop } = f.runFor(id).headless ?? {}
        expect(stop).toMatchObject({ reason: 'limit', resumes: midnight })
        expect(stop?.message).toContain('The limit of the run itself was not reached.')
        expect(stop?.next).toContain(`It goes on from ${midnight} by itself`)
        shown = await f.scripted('status')
        report = await f.scripted('factory', 'report')
        quietDay()
      },
      f.stop,
    ],
    { start, args: ['--interval', '1440'] },
  )
  expect(result.code, result.text).toBe(0)
  expect(shown).toContain(`waits for the allowance of a day, from ${midnight}`)
  expect(report).toContain(`It goes on from ${midnight} by itself`)
  expect(f.runFor(id).headless?.stop).toMatchObject({ reason: 'endpoint' })
  expect(result.report.escalations).toBeUndefined()
  expect(f.sent()).toEqual([])
})

it.each([
  ['goes on in the same day once there is some allowance', 0, 'endpoint'],
  ['leaves it alone until then', 86_400_000, 'limit'],
] as const)('%s', async (_name, later, reason) => {
  await busyDay()
  await f.watch([f.stop])
  const { id: run, headless } = f.runFor(id)
  const stop = headless?.stop
  if (!stop) throw new Error('Expected the run to stop.')
  quietDay()
  const resumes = new Date(Date.now() + later).toISOString()
  appendEvent(f.store, run, f.project, { type: 'headless.stopped', stop: { ...stop, resumes } })
  await f.watch([f.stop])
  expect(f.runFor(id).headless?.stop).toMatchObject({ reason })
  expect(f.sent()).toEqual([])
})

it('still tells the person about a run that reached its own limit', async () => {
  await f.scripted(...grant, '--tokens', '1,1000')
  await f.watch([f.stop])
  const { stop } = f.runFor(id).headless ?? {}
  expect(stop?.resumes).toBeUndefined()
  expect(stop?.message).toContain('The run reached its 1 output token limit.')
  expect(f.sent()).toMatchObject([{ WHOLELOOP_NOTIFY_KIND: 'limit' }])
})
