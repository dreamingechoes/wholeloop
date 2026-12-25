// A build with a minimum goes round its review until it is good enough, with nobody asking for it, and
// nothing is committed before that.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { asked, heard } from '../review/angles-fixture.js'
import { corrections, FOUND, finds, found, held, more, order, rounds } from './held-fixture.js'
import { grant } from './recovery-fixture.js'
import { stateOf, turns } from './review-fixture.js'

it('corrects what the review found, and commits only once it passed', async () => {
  const { f, slug } = await held()
  const { code, result, err } = await f.invoke(['run', slug], finds(true))
  expect({ code, endpoint: result.endpoint }, JSON.stringify(result.stop)).toEqual({
    code: 0,
    endpoint: 'draft',
  })
  expect(order(f, 'check.recorded', 'build.reviewed', 'build.committed', 'pr.opened')).toEqual([
    ...['check.recorded', 'build.reviewed', 'check.recorded', 'build.reviewed'],
    ...['build.committed', 'pr.opened'],
  ])
  expect(rounds(f)).toMatchObject([
    { round: 1, passed: false, findings: [{ note: FOUND.note }] },
    { round: 2, passed: true, findings: [], aside: [{ why: 'refuted', reason: 'It is gone.' }] },
  ])
  expect(rounds(f)[1]?.tree).toBe(stateOf(f, slug).committedTree)
  expect(err).toContain(`${slug}, review from 1 angle, round 2 of 3.`)
  expect(err).toContain('  tests  reads once the others are content')
  // The build goes on in the conversation it had, and is told what to correct.
  const [correction] = corrections(f)
  expect(correction).toMatchObject({ corrects: 1, resumed: true })
  expect(correction.prompt).not.toContain('You can only edit')
  expect(correction.brief).toContain('1. titles.js:1 — A tab is not a space here. (serious,')
  // The second time, an angle reads only what changed.
  const again = heard(f).filter(({ angle }) => angle === 'tests')[1].prompt
  expect(again).toContain('has only what is different since then')
  const judged = heard(f).filter(({ angle }) => angle === 'correctness/refute')[1].prompt
  expect(judged).toContain('The build changed the code since then.')
  expect(turns(f).filter(({ step }) => step === 'build')).toHaveLength(3)
  // Its review comes before the commit, so there is no other one after it.
  expect(result.review).toMatchObject({ reviews: 2, minimum: 10, passed: true, open: [] })
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain('Passed in round 2, with a limit of 3 rounds.')
  expect(body).toContain('| Angle | Needed | Round 1 | Round 2 |')
  expect(body).toContain('| correctness | 10 | 5 | 10 |')
  expect(body).toContain('- correctness: opencode fixture/reader')
  expect(body).toContain('<summary>1 finding refuted by the second reviewer</summary>')
  expect(await f.text(['log', slug])).toContain('Review round 1 did not pass. correctness 5, tests')
})

it('lets an answer close a finding only when the second reviewer agrees', async () => {
  const { f, slug } = await found()
  await more(f)
  const WHOLELOOP_TEST_HELD = JSON.stringify([{ answers: { 1: 'The spec leaves tabs out.' } }])
  const { result } = await f.invoke(['run', slug], { ...finds(true), WHOLELOOP_TEST_HELD })
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  const judged = heard(f).filter(({ angle }) => angle === 'correctness/refute')[1].prompt
  expect(judged).toContain('The build left the code as it is and says: The spec leaves tabs out.')
  // Nothing changed, so no reader starts again.
  expect(asked(f)).toEqual([
    ...['correctness', 'tests', 'correctness/refute'].sort(
      (a, b) => asked(f).indexOf(a) - asked(f).indexOf(b),
    ),
    'correctness/refute',
  ])
  expect(rounds(f)[1]?.scores).toMatchObject([{ score: 10 }, { score: 10, kept: true }])
  expect(result.review.answers).toMatchObject([{ reason: 'The spec leaves tabs out.' }])
})

it('is told which files it can edit, first and in a correction', async () => {
  const { f, slug } = await held()
  await grant(f, 'draft', '--paths', 'titles.js,titles.test.js')
  await f.invoke(['run', slug], finds(true))
  const only = 'You can only edit titles.js, titles.test.js.'
  expect(heard(f).find(({ builds }) => builds)?.prompt).toContain(only)
  const [{ prompt }] = corrections(f)
  expect(prompt).toContain(only)
  expect(prompt).toContain('answer it with the name of the file')
})

it('goes back to the build when a correction breaks a check, within its attempts', async () => {
  const { f, slug } = await held()
  const broken = { code: "module.exports = () => 'broken'" }
  const WHOLELOOP_TEST_HELD = JSON.stringify([
    broken,
    { code: "module.exports = (value) => value.trim().replace(/ +/g, ' ')" },
  ])
  const env = { ...finds(true), WHOLELOOP_TEST_HELD }
  await more(f)
  const { result } = await f.invoke(['run', slug], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(corrections(f).map(({ corrects }) => corrects)).toEqual([1, 2])
  expect(corrections(f)[1].brief).toContain('A tab is not a space here.')
  expect(rounds(f)).toHaveLength(2)
})
