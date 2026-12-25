// What stops a build with a minimum, what the person can answer then, and what no model can decide.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { asked, heard, told } from '../review/angles-fixture.js'
import { commits, finds, found, held, more, rounds, spent } from './held-fixture.js'
import { grant } from './recovery-fixture.js'
import { stateOf } from './review-fixture.js'

it('stops for the person when a round closes nothing, and each choice goes on', async () => {
  const { f, slug } = await found()
  await more(f)
  const WHOLELOOP_TEST_HELD = JSON.stringify([
    { answers: { 1: 'I like it.' } },
    { code: '// corrected' },
  ])
  const env = { ...finds(false, true), WHOLELOOP_TEST_HELD }
  const stopped = await f.invoke(['run', slug], env)
  expect(stopped.result).toMatchObject({ endpoint: 'planned', stop: { reason: 'person' } })
  expect(stopped.result.stop.message).toBe(
    'The last round of its review closed no finding, and 1 finding is still open. Nothing was committed.',
  )
  for (const choice of ['--review-rounds', 'wl review accept', 'wl drop'])
    expect(stopped.result.stop.next).toContain(choice)
  expect(commits(f)).toBe(0)
  const before = asked(f).length
  // Running it again without a choice asks the same, and spends nothing.
  expect((await f.invoke(['run', slug], env)).result.stop).toEqual(stopped.result.stop)
  expect(asked(f)).toHaveLength(before)
  expect((await f.invoke(['build', 'start', slug, '--review-rounds', '5'])).code).toBe(0)
  const { result } = await f.invoke(['run', slug], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(rounds(f).map(({ round, passed }) => [round, passed])).toEqual([
    [1, false],
    [2, false],
    [3, true],
  ])
})

it('stops at the last round, and commits once the person accepted what is open', async () => {
  const { f, slug, stop } = await spent()
  expect(stop.message).toContain('The review used its 1 round, and 1 finding is still open.')
  expect(commits(f)).toBe(0)
  const accept = ['review', 'accept', slug, '--note', 'Nobody types a tab here.']
  expect((await f.invoke(accept)).result.accepted.note).toBe('Nobody types a tab here.')
  const on = await f.invoke(['run', slug])
  expect(on.result.endpoint, JSON.stringify(on.result.stop)).toBe('draft')
  expect(on.result.review.accepted).toBe('Nobody types a tab here.')
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain('Accepted by the person, because Nobody types a tab here.')
  expect(body).toContain('`titles.js:1` (correctness): A tab is not a space here.')
})

it('ends with the work dropped when the person says so', async () => {
  const { f, slug } = await spent()
  expect((await f.invoke(['drop', slug, 'Not worth it.'])).code).toBe(0)
  expect(stateOf(f, slug).phase).toBe('dropped')
  expect(commits(f)).toBe(0)
})

it('stops at the attempts of the policy, also with findings left', async () => {
  const { f, stop } = await found()
  expect(stop).toMatchObject({ reason: 'limit' })
  expect(stop.message).toContain('its review still has open findings')
  expect(commits(f)).toBe(0)
})

it('says when a policy allows fewer attempts than rounds', async () => {
  const { f } = await held()
  const policy = async () => f.text(['policy', 'show'])
  await grant(f, 'draft', '--points', 'spec', '--attempts', '2', '--hours', '1')
  expect(await policy()).toContain('it stops after 2. Grant --attempts 3 to use every round.')
  await grant(f, 'draft', '--points', 'spec', '--attempts', '3', '--hours', '1')
  expect(await policy()).not.toContain('Grant --attempts')
})

it('does not use a round when an angle has no answer', async () => {
  const { f, slug } = await held()
  const plan = told({ tests: { silent: 2 } })
  const stopped = await f.invoke(['run', slug], plan)
  expect(stopped.result).toMatchObject({ endpoint: 'planned', stop: { reason: 'client' } })
  expect(stopped.result.stop.message).toContain('nothing was committed. No answer from tests.')
  expect(rounds(f)).toEqual([])
  const { result } = await f.invoke(['run', slug], plan)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(asked(f).sort()).toEqual(['correctness', 'tests', 'tests', 'tests'])
  expect(rounds(f)).toMatchObject([{ round: 1, passed: true }])
})

it('refuses a commit that comes early, and a model that accepts or allows itself more', async () => {
  const { f, slug } = await held()
  const calls = [
    // Looking at the work is free in a turn, and nobody is there to see a browser.
    ['view'],
    ['build', 'commit', slug, '--message', 'fix(titles): early'],
    ['review', 'accept', slug, '--note', 'Fine.'],
  ]
  const WHOLELOOP_TEST_HELD = JSON.stringify([{ calls }])
  const { result } = await f.invoke(['run', slug], {
    ...finds(true),
    WHOLELOOP_TEST_HELD,
    WHOLELOOP_TEST_HASTY: '1',
  })
  const early = heard(f).find((entry) => 'early' in entry)
  expect(early).toMatchObject({ early: 1 })
  expect(early.said).toContain('end the turn here')
  expect(heard(f).filter(({ called }) => called)).toMatchObject([
    { status: 0 },
    { status: 1 },
    { status: 3 },
  ])
  expect(result.stop).toMatchObject({ reason: 'refused' })
  expect(commits(f)).toBe(0)
  for (const extra of [
    ['build', 'start', slug, '--review-rounds', '9'],
    ['config', 'set', 'review-minimum', '1', '--user'],
  ]) {
    const env = { WHOLELOOP_HEADLESS: stateOf(f, slug).id, WHOLELOOP_HEADLESS_STEP: 'build' }
    expect((await f.invoke(extra, env)).code).toBe(3)
  }
})
