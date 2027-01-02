// A build that its review does not let through is parked. The factory goes on with other work, and
// takes the build up again once the person chose, without being told to.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { told } from '../review/angles-fixture.js'
import { failure, replies } from '../review/qa-fixture.js'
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
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--points',
      'spec',
      '--until',
      'draft',
      '--hours',
      '1,2',
    ],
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
})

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
})

it.concurrent('parks a demonstrated failure in the factory without consuming a second reading', async () => {
  const f = await held()
  await f.scripted('config', 'set', 'qa-client', 'opencode', '--user')
  await f.scripted('config', 'set', 'qa-model', 'fixture/reader', '--user')
  await f.scripted('config', 'set', 'qa', 'on', '--user')
  await f.scripted('config', 'set', 'qa-rounds', '1', '--user')
  await f.scripted('config', 'set', 'qa-readers', '1', '--user')
  f.env.WHOLELOOP_TEST_QA = JSON.stringify({
    ...replies,
    split: 'copy',
    reader: { answers: [{ ...failure, command: 'test -f fixed' }] },
  })
  await f.command(['factory', '--client', 'opencode', '--json'])
  const run = f.runFor(String(first?.number))
  expect(run.gate?.qa?.stopped).toBe('rounds')
  expect(run.commit).toBeNull()
  expect(run.headless?.stop).toMatchObject({ reason: 'person', held: true })
  const before = f.events(run.slug).length
  await f.command(['factory', '--client', 'opencode', '--json'])
  expect(f.events(run.slug)).toHaveLength(before)
})

it.concurrent.each([
  ['corrects a demonstrated failure', { ...failure, command: 'grep -q correction titles.js' }, 2],
  ['goes on with what nobody could prove', { ...failure, status: 'cannot tell', command: '' }, 1],
])('%s without anybody', async (_name, answer, readings) => {
  const f = await held()
  for (const [key, value] of [
    ['review-rounds', '3'],
    ['qa-client', 'opencode'],
    ['qa-model', 'fixture/reader'],
    ['qa', 'on'],
    ['qa-readers', '1'],
  ] as const)
    await f.scripted('config', 'set', key, value, '--user')
  Object.assign(f.env, told({ correctness: { findings: [] } }))
  f.env.WHOLELOOP_TEST_QA = JSON.stringify({
    ...{ ...replies, split: 'copy', reader: { answers: [answer] } },
  })
  await f.command(['factory', '--client', 'opencode', '--json'])
  const run = f.runFor(String(first?.number))
  expect(run.commit, JSON.stringify(run.headless?.stop)).toBeTruthy()
  expect(run.gate?.qa?.reviews.map(({ passed }) => passed)).toEqual(
    readings === 2 ? [false, true] : [true],
  )
  expect(run.gate?.qa?.reviews.at(-1)?.tree).toBe(run.committedTree)
  const body = f.pullRequests().find(({ head }) => head === run.branch)?.body ?? ''
  // The reader insists after the correction, and a case that passes now proves nothing in favour.
  expect(body).toContain('No conclusive evidence for')
})
