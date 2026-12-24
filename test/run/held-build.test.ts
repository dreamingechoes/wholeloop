// A build with a minimum goes round its review until it is good enough, with nobody asking for it, and
// nothing is committed before that.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { asked, heard } from '../review/angles-fixture.js'
import { fixture, idea } from './headless-fixture.js'
import {
  corrections,
  FOUND,
  finds,
  found,
  held,
  minimum,
  more,
  order,
  rounds,
} from './held-fixture.js'
import { APPROVE, grant } from './recovery-fixture.js'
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
  expect(err).toContain(`${slug}, review from 2 angles, round 2 of 3.`)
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
  expect(body).toContain('| correctness | 10 | 10 | opencode fixture/reader | 5, 10 |')
  expect(body).toContain('Refuted by the second reviewer')
  expect(await f.text(['log', slug])).toContain('Review round 1 did not pass. correctness 5, tests')
})

it('lets an answer close a finding only when the second reviewer agrees', async () => {
  const { f, slug } = await found()
  await more(f)
  const WL_TEST_HELD = JSON.stringify([{ answers: { 1: 'The spec leaves tabs out.' } }])
  const { result } = await f.invoke(['run', slug], { ...finds(true), WL_TEST_HELD })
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
  const WL_TEST_HELD = JSON.stringify([
    broken,
    { code: "module.exports = (value) => value.trim().replace(/ +/g, ' ')" },
  ])
  const env = { ...finds(true), WL_TEST_HELD }
  await more(f)
  const { result } = await f.invoke(['run', slug], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(corrections(f).map(({ corrects }) => corrects)).toEqual([1, 2])
  expect(corrections(f)[1].brief).toContain('A tab is not a space here.')
  expect(rounds(f)).toHaveLength(2)
})

it('approves its own result when the person granted a review by angles', async () => {
  const f = await fixture()
  // Nobody wrote how often this repository stops, so the default asks for the result.
  const path = join(f.root, '.wholeloop', 'config.json')
  const { approvals: _approvals, ...config } = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, JSON.stringify(config))
  git(f.root, ['commit', '-qam', 'chore: leave the approvals open'])
  git(f.root, ['push', '-q', 'origin', 'HEAD'])
  await grant(f, 'planned')
  const { slug } = (await f.invoke(idea)).result
  await f.invoke(['run', slug, '--reply', APPROVE])
  await minimum(f)
  const points = ['--points', 'spec,result', '--attempts', '3', '--hours', '1']
  await grant(f, 'draft', ...points, '--review', 'angles')
  // It leaves the option out, and nobody else could take the decision.
  const env = { ...finds(true), WL_TEST_RUN_FORGETS_BY: '1' }
  const { result } = await f.invoke(['run', slug], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(result.decisions).toMatchObject([{ point: 'result', angles: [10, 10] }])
  expect(rounds(f).map(({ passed }) => passed)).toEqual([false, true])
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toMatch(
    /result decided by policy \S+\. Review by angles 10, 10, minimum 10\. No person/,
  )
})

it('waits for the person when the policy does not cover the result', async () => {
  const f = await fixture('spec-and-result')
  await grant(f, 'planned')
  const { slug } = (await f.invoke(idea)).result
  await f.invoke(['run', slug, '--reply', APPROVE])
  await minimum(f)
  // The policy does not cover the result, so an answer of the person is still needed.
  await grant(f, 'draft', '--points', 'spec', '--attempts', '3', '--hours', '1')
  const { result } = await f.invoke(['run', slug], finds(true))
  const reason = 'The result needs a person’s review or approval.'
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason: 'person', message: reason })
  expect(stateOf(f, slug).commit).toBeFalsy()
  const log = await f.text(['log', slug])
  expect(log).toContain(`Waited for the person: ${reason}`)
  expect(log).not.toContain('Asked the person')
  // Its answer is the approval of these files, as before.
  const answered = await f.invoke(
    ['run', slug, '--reply', 'I approve the checked result.'],
    finds(true),
  )
  expect(answered.result.endpoint, JSON.stringify(answered.result.stop)).toBe('draft')
  expect(answered.result.decisions).toEqual([])
})
