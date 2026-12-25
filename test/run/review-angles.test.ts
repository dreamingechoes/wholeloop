// An unattended build is reviewed from several angles before anything is published. The policy counts
// each turn, and what survives the second look goes back to the build once.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { appendEvent } from '../../src/state/store.js'
import { alive, crashDuring } from '../helpers/crash.js'
import { repeatFixture } from '../helpers/temp.js'
import { asked, heard, told } from '../review/angles-fixture.js'
import { eventsOf, grant, only } from './recovery-fixture.js'
import { committed, stateOf, turns } from './review-fixture.js'

const FOUND = { level: 'serious', file: 'titles.js', line: 1, note: 'A tab is not a space here.' }
const reviewed = repeatFixture(
  async () => {
    const { f, slug } = await committed()
    await f.invoke(['config', 'set', 'run-review', 'angles', '--user'])
    await f.invoke(['config', 'set', 'review-angles', 'correctness,tests', '--user'])
    writeFileSync(f.log, '')
    return { f, slug }
  },
  ({ f }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)

it('opens the draft after a clear review, and counts every turn', async () => {
  const { f, slug } = await reviewed()
  const { code, result, err } = await f.invoke(['run', slug])
  expect({ code, endpoint: result.endpoint }, JSON.stringify(result.stop)).toEqual({
    code: 0,
    endpoint: 'draft',
  })
  expect(err).toContain(`${slug}, review from 2 angles.`)
  expect(asked(f).sort()).toEqual(['correctness', 'tests'])
  const own = result.turns.filter(({ angle }: { angle?: string }) => angle)
  expect(own).toHaveLength(2)
  for (const turn of own)
    expect(turn).toMatchObject({ step: 'build', model: 'fixture/reader', tokens: 4, seconds: 1 })
  expect(result.review).toEqual({
    reviews: 1,
    open: [],
    answers: [],
    scores: [
      { angle: 'correctness', score: 10 },
      { angle: 'tests', score: 10 },
    ],
  })
  expect(result.models).toContainEqual(
    expect.objectContaining({ model: 'fixture/reader', review: true, turns: 2, tokens: 8 }),
  )
  const spent = result.turns.reduce(
    (sum: number, { tokens }: { tokens: number }) => sum + tokens,
    0,
  )
  expect((await f.invoke(['policy', 'show'])).result.usage.tokens).toBe(spent)
  // The review file has them too, and nothing is counted twice.
  expect((await f.invoke(['cost', slug])).result.models).toEqual(result.models)
  expect((await f.invoke(['cost', '--by', 'angle'])).result.angles).toHaveLength(2)
  const log = await f.text(['log', slug])
  expect(log).toContain('from 2 angles: no findings. correctness 10, tests 10')
  expect(log).toContain('Turn ended, review, tests')
  // A clear review of models is still not the person's.
  expect(only(f)).not.toHaveProperty('review')
})

it('sends what survives back once, and asks each angle again with its own answers', async () => {
  const { f, slug } = await reviewed()
  const { result } = await f.invoke(['run', slug], {
    ...told({
      correctness: { rounds: [[FOUND], [{ ...FOUND, note: 'Still not a space.' }]] },
      tests: { rounds: [[{ ...FOUND, note: 'No test for a tab.' }], []] },
      'tests/refute': { verdicts: { 1: ['refuted', 'titles.test.js:3 has one.'] } },
    }),
    WHOLELOOP_TEST_RUN_ANSWER: 'The spec leaves tabs out.',
  })
  expect(result, JSON.stringify(result.stop)).toMatchObject({
    endpoint: 'draft',
    review: {
      reviews: 2,
      open: [{ note: 'Still not a space.', angle: 'correctness', level: 'serious' }],
      scores: [
        { angle: 'correctness', score: 5 },
        { angle: 'tests', score: 10 },
      ],
    },
  })
  const followUp = turns(f).filter(({ step }) => step === 'build')
  expect(followUp).toHaveLength(1)
  const brief = readFileSync(join(f.root, '.wholeloop', 'work', slug, 'feedback.md'), 'utf8')
  expect(brief).toContain('1. titles.js:1 — A tab is not a space here. (serious, correctness)')
  expect(brief).not.toContain('No test for a tab.')
  const second = (name: string) =>
    heard(f)
      .filter(({ angle }) => angle === name)
      .at(-1).prompt
  expect(second('correctness')).toContain(
    'A tab is not a space here. The build left the code as it is: The spec leaves tabs out.',
  )
  // The commit is the same, so an angle with nothing left has nothing new to read.
  expect(asked(f).filter((angle) => angle.startsWith('tests'))).toEqual(['tests', 'tests/refute'])
})

it('keeps the commit and stops when an angle has no answer, and then asks only that one', async () => {
  const { f, slug } = await reviewed()
  const plan = told({ tests: { silent: 2 } })
  const stopped = await f.invoke(['run', slug], plan)
  expect(stopped.result).toMatchObject({
    endpoint: 'built',
    stop: { reason: 'client', review: true, step: 'build' },
  })
  expect(stopped.result.stop.message).toContain('No answer from tests.')
  const { commit } = stateOf(f, slug)
  const { result } = await f.invoke(['run', slug], plan)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(asked(f).sort()).toEqual(['correctness', 'tests', 'tests', 'tests'])
  expect(stateOf(f, slug).buildCommits).toEqual([commit])
})

it.each([
  ['the run', 0, undefined],
  ['the day', 5000, expect.stringMatching(/T00:00:00\.000Z$/)],
])('starts no other turn once %s has nothing left', async (_name, others, resumes) => {
  const { f, slug } = await reviewed()
  const spent = (await f.invoke(['policy', 'show'])).result.usage.tokens
  await f.invoke(['config', 'set', 'review-parallel', '1', '--user'])
  const turn = { step: 'plan' as const, seconds: 1, tokens: others, recorded: [] }
  for (const event of [
    { type: 'plan.started', slug: 'other-work', workType: 'fix', idea: 'Other work' },
    { type: 'headless.started', client: 'opencode', model: null },
    { type: 'headless.turn', turn: { ...turn, at: new Date().toISOString() } },
  ] as const)
    appendEvent(f.store, 'other-work-fixture', f.root, event)
  const limit = others ? `${others},${spent + others + 2}` : String(spent + 2)
  await grant(f, 'draft', '--points', 'spec', '--attempts', '3', '--hours', '1', '--tokens', limit)
  const { result } = await f.invoke(['run', slug])
  expect(result.stop).toMatchObject({ reason: 'limit', review: true })
  // What the day cut goes on by itself, and what the run spent waits for the person (#568).
  expect(result.stop.resumes).toEqual(resumes)
  expect(asked(f)).toEqual(['correctness'])
})

it('goes on after its controller was killed, with the answers it had', async () => {
  const { f, slug } = await reviewed()
  const plan = told({ tests: { hangs: 1 } })
  const client = await crashDuring('none', ['run', slug], f.root, f.environment(plan))
  expect(stateOf(f, slug).headless?.current).toMatchObject({ angles: 2 })
  const { code, result } = await f.invoke(['run', slug], plan)
  expect(code, JSON.stringify(result.stop)).toBe(0)
  expect(alive(client)).toBe(false)
  expect(asked(f).sort()).toEqual(['correctness', 'tests', 'tests'])
  expect(result.turns.filter(({ angle }: { angle?: string }) => angle)).toMatchObject([
    { angle: 'correctness', tokens: 4 },
    { angle: 'tests', interrupted: true },
    { angle: 'tests', tokens: 4 },
  ])
  expect(eventsOf(f)).toContainEqual(
    expect.objectContaining({
      type: 'headless.interrupted',
      found: ['The review from several angles had no recorded end.'],
    }),
  )
}, 20_000)

it('needs the client of every angle before the first turn', async () => {
  const { f, slug } = await reviewed()
  writeExecutable(join(dirname(f.log), 'claude'), '#!/bin/sh\nexit 1\n')
  await f.invoke(['config', 'set', 'review.tests.client', 'claude', '--user'])
  rmSync(join(dirname(f.log), 'claude'))
  const PATH = [dirname(f.log), f.gh.bin, dirname(process.execPath), '/usr/bin', '/bin'].join(':')
  const { code, result } = await f.invoke(['run', slug], { PATH })
  expect(code).toBe(3)
  expect(result.message).toContain('The tests angle of the review needs claude')
  expect(asked(f)).toEqual([])
})
