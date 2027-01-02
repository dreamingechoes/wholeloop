// The specs of a queue reach their minimum with nobody typing: the policy approves the ones that do,
// and one with a question for the person waits for the answer while the others go on.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { told } from '../review/angles-fixture.js'
import { isolatePath } from './fixture.js'
import { watchFixture } from './watch-fixture.js'

const FOUND = {
  ...{ level: 'serious', file: 'spec.md', line: 4 },
  note: 'The goal and the criterion cannot both be true.',
}
const QUESTION = 'Does a tab count as a space?'
const [first, second] = QUEUE

async function granted(queue: (typeof QUEUE)[number][], angles: Parameters<typeof told>[0]) {
  const f = watchFixture()
  isolatePath(f)
  await configureFactory(f, queue)
  await f.notifier()
  for (const [key, value] of [
    ['review-model', 'fixture/reader'],
    ['plan-minimum', '10'],
    ['plan-angles', 'criteria,scope'],
  ] as const)
    await f.scripted('config', 'set', key, value, '--user')
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--until',
      'draft',
      '--points',
      'spec,result',
      '--runs',
      '4',
    ],
    ...['--hours', '1,2', '--paths', 'titles.js,titles.test.js'],
  )
  Object.assign(f.env, told(angles))
  const types = (slug: string) =>
    f
      .events(slug)
      .flatMap(({ type }) =>
        ['plan.checked', 'plan.reviewed', 'plan.approved', 'build.committed'].includes(type)
          ? [type]
          : [],
      )
  return { ...f, types }
}

it.concurrent('approves a corrected spec by policy and goes on to the draft', async () => {
  const f = await granted([first] as never, {
    criteria: { rounds: [[FOUND], []] },
    'criteria/refute': {
      verdictRounds: [
        ['confirmed', 'Yes.'],
        ['refuted', 'It says so now.'],
      ],
    },
  })
  const { code, text } = await f.watch([f.stop], { args: ['--interval', '5'] })
  expect(code, text).toBe(0)
  const item = f.runFor(String(first?.number))
  expect(item.pr, JSON.stringify(item.headless?.stop)).toBeTruthy()
  expect(f.types(item.slug)).toEqual([
    ...['plan.checked', 'plan.reviewed', 'plan.checked', 'plan.reviewed'],
    ...['plan.approved', 'build.committed'],
  ])
  const decision = item.policyDecisions?.find(({ point }) => point === 'spec')
  expect(JSON.stringify(decision)).toContain('review by angles 10, 10')
  expect(f.sent()).toEqual([])
})

it.concurrent('parks one item with its question, goes on with the other, and takes the answer', async () => {
  const f = await granted([first, second] as never, {
    criteria: { rounds: [[{ ...FOUND, asks: QUESTION }], []] },
    'criteria/refute': {
      verdictRounds: [
        ['confirmed', 'Yes.'],
        ['refuted', 'It says so now.'],
      ],
    },
  })
  const parked = String(first?.number)
  const result = await f.watch(
    [
      async () => {
        const { headless, slug, specHash } = f.runFor(parked)
        expect(headless?.stop).toMatchObject({ reason: 'person', step: 'plan' })
        expect(headless?.stop?.message).toContain(QUESTION)
        expect(specHash).toBeNull()
        expect(f.runFor(String(second?.number)).pr).toBeTruthy()
        expect(f.sent()).toHaveLength(1)
        await f.scripted('answer', slug, 'A tab stays a tab.')
      },
      f.stop,
    ],
    { args: ['--interval', '5'] },
  )
  expect(result.code, result.text).toBe(0)
  const item = f.runFor(parked)
  expect(item.pr, JSON.stringify(item.headless?.stop)).toBeTruthy()
  expect(f.types(item.slug)).toEqual([
    ...['plan.checked', 'plan.reviewed', 'plan.checked', 'plan.reviewed'],
    ...['plan.approved', 'build.committed'],
  ])
})

it.concurrent('parks a spec that used its rounds, with nothing approved', async () => {
  const f = await granted([first] as never, {
    criteria: { rounds: [[FOUND], []] },
    'criteria/refute': { verdicts: { 1: ['confirmed', 'It still says both.'] } },
  })
  const { code, text } = await f.watch([f.stop], { args: ['--interval', '5'] })
  expect(code, text).toBe(0)
  const item = f.runFor(String(first?.number))
  expect(item.headless?.stop).toMatchObject({ reason: 'person', step: 'plan', held: true })
  expect(item.specHash).toBeNull()
  expect(f.sent()).toHaveLength(1)
})
