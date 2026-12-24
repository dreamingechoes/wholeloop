// A build that its review does not let through is parked. The factory goes on with other work, and
// takes the build up again once the person chose, without being told to.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { told } from '../review/angles-fixture.js'
import { watchFixture } from './watch-fixture.js'

const FOUND = { level: 'serious', file: 'titles.js', line: 1, note: 'A tab is not a space here.' }
const [first, second] = QUEUE

async function held() {
  const f = watchFixture()
  await configureFactory(f, [first, second])
  await f.notifier()
  await f.scripted('config', 'set', 'run-review', 'off', '--user')
  await f.scripted('config', 'set', 'review-model', 'fixture/reader', '--user')
  await f.scripted('config', 'set', 'review-minimum', '10', '--user')
  await f.scripted('config', 'set', 'review-rounds', '1', '--user')
  await f.scripted('config', 'set', 'review-angles', 'correctness', '--user')
  await f.scripted(
    ...['policy', 'grant', '--points', 'spec', '--until', 'draft', '--hours', '1,2'],
    ...['--runs', '4'],
  )
  // Only the first review finds something, so only the first item is held back.
  Object.assign(
    f.env,
    told({
      correctness: { rounds: [[FOUND], []] },
      'correctness/refute': {
        verdictRounds: [
          ['confirmed', 'It happens.'],
          ['refuted', 'It is gone.'],
        ],
      },
    }),
  )
  return f
}
const committed = (f: Awaited<ReturnType<typeof held>>, item: string) =>
  f.events(f.runFor(item).slug).filter(({ type }) => type === 'build.committed').length

it.concurrent('parks the build, goes on with the next item and resumes it once accepted', async () => {
  const f = await held()
  const parked = String(first?.number)
  const other = String(second?.number)
  const result = await f.watch(
    [
      async () => {
        const { slug, headless } = f.runFor(parked)
        expect(headless?.stop).toMatchObject({ reason: 'person', held: true })
        expect(committed(f, parked)).toBe(0)
        expect(committed(f, other)).toBe(1)
        expect(f.sent()).toHaveLength(1)
        // Words alone do not let it through, and the refusal repeats the choices.
        const words = await f.command(['answer', slug, 'Go ahead.', '--json'])
        expect(words.code).toBe(3)
        expect(words.output).toContain('wl review accept')
        await f.scripted('review', 'accept', slug, '--note', 'Nobody types a tab here.')
      },
      f.stop,
    ],
    { args: ['--interval', '5'] },
  )
  expect(result.code, result.text).toBe(0)
  expect(f.runFor(parked)).toMatchObject({
    phase: 'in review',
    gate: { accepted: { note: 'Nobody types a tab here.' } },
  })
  expect(committed(f, parked)).toBe(1)
  expect(f.sent()).toHaveLength(1)
}, 30_000)

it.concurrent('leaves a parked build alone until the person chooses', async () => {
  const f = await held()
  await f.command(['factory', '--client', 'opencode', '--json'])
  const parked = String(first?.number)
  const before = f.events(f.runFor(parked).slug).length
  await f.command(['factory', '--client', 'opencode', '--json'])
  expect(f.events(f.runFor(parked).slug)).toHaveLength(before)
  await f.scripted('build', 'start', f.runFor(parked).slug, '--review-rounds', '2')
  await f.command(['factory', '--client', 'opencode', '--json'])
  const run = f.runFor(parked)
  expect(run.phase).toBe('in review')
  expect(run.gate?.reviews.map(({ round, passed }) => [round, passed])).toEqual([
    [1, false],
    [2, true],
  ])
}, 30_000)
