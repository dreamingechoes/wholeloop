// A build with a minimum goes round its review until it is good enough, with nobody asking for it, and
// nothing is committed before that.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import type { RunEvent } from '../../src/state/events.js'
import { alive, crashDuring } from '../helpers/crash.js'
import { repeatFixture } from '../helpers/temp.js'
import { asked, heard, told } from '../review/angles-fixture.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, eventsOf, type Fixture, grant } from './recovery-fixture.js'
import { ready, stateOf, turns } from './review-fixture.js'

const folders = ({ f }: { f: Fixture }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin]
const minimum = async (f: Fixture) => {
  await f.invoke(['config', 'set', 'run-review', 'off', '--user'])
  await f.invoke(['config', 'set', 'review-model', 'fixture/reader', '--user'])
  await f.invoke(['config', 'set', 'review-minimum', '10', '--user'])
  await f.invoke(['config', 'set', 'review-angles', 'correctness,tests', '--user'])
  writeFileSync(f.log, '')
}
/** An approved spec whose build has to reach 10. */
const held = repeatFixture(async () => {
  const { f, slug } = await ready()
  await minimum(f)
  return { f, slug }
}, folders)

const FOUND = { level: 'serious', file: 'titles.js', line: 1, note: 'A tab is not a space here.' }
const rounds = (f: Fixture) =>
  eventsOf(f).flatMap((event) => (event.type === 'build.reviewed' ? [event.result] : []))
const order = (f: Fixture, ...types: RunEvent['type'][]) =>
  eventsOf(f).flatMap(({ type }) => (types.includes(type) ? [type] : []))
const commits = (f: Fixture) => eventsOf(f).filter(({ type }) => type === 'build.committed').length
const corrections = (f: Fixture) => heard(f).filter(({ corrects }) => corrects)
/** Finds one problem first, and the second reviewer says whether each round solved it. */
const finds = (...solved: boolean[]) => {
  const verdicts = solved.map((one) => (one ? ['refuted', 'It is gone.'] : ['confirmed', 'Yes.']))
  return told({
    correctness: { rounds: [[FOUND], []] },
    'correctness/refute': { verdictRounds: [['confirmed', 'It happens.'], ...verdicts] },
  })
}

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
  const { f, slug } = await held()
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

it('stops for the person when a round closes nothing, and each choice goes on', async () => {
  const { f, slug } = await held()
  const WL_TEST_HELD = JSON.stringify([{ answers: { 1: 'I like it.' } }, { code: '// corrected' }])
  const env = { ...finds(false, true), WL_TEST_HELD }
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

it('stops at the last round, and commits once the person accepted what is open', async () => {
  const { f, slug } = await held()
  await f.invoke(['config', 'set', 'review-rounds', '1', '--user'])
  const { result } = await f.invoke(['run', slug], finds())
  expect(result.stop.message).toContain('The review used its 1 round, and 1 finding is still open.')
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
  const { f, slug } = await held()
  await f.invoke(['config', 'set', 'review-rounds', '1', '--user'])
  await f.invoke(['run', slug], finds())
  expect((await f.invoke(['drop', slug, 'Not worth it.'])).code).toBe(0)
  expect(stateOf(f, slug).phase).toBe('dropped')
  expect(commits(f)).toBe(0)
})

it('goes back to the build when a correction breaks a check, within its attempts', async () => {
  const { f, slug } = await held()
  const broken = { code: "module.exports = () => 'broken'" }
  const WL_TEST_HELD = JSON.stringify([
    broken,
    { code: "module.exports = (value) => value.trim().replace(/ +/g, ' ')" },
  ])
  const env = { ...finds(true), WL_TEST_HELD }
  await grant(f, 'draft', '--points', 'spec', '--attempts', '5', '--hours', '1')
  const { result } = await f.invoke(['run', slug], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(corrections(f).map(({ corrects }) => corrects)).toEqual([1, 2])
  expect(corrections(f)[1].brief).toContain('A tab is not a space here.')
  expect(rounds(f)).toHaveLength(2)
})

it('stops at the attempts of the policy, also with findings left', async () => {
  const { f, slug } = await held()
  await grant(f, 'draft', '--points', 'spec', '--attempts', '1', '--hours', '1')
  const { result } = await f.invoke(['run', slug], finds(true))
  expect(result.stop).toMatchObject({ reason: 'limit' })
  expect(result.stop.message).toContain('its review still has open findings')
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
  const { result } = await f.invoke(['run', slug], finds(true))
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(result.decisions).toMatchObject([{ point: 'result', angles: [10, 10] }])
  expect(rounds(f).map(({ passed }) => passed)).toEqual([false, true])
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toMatch(
    /result decided by policy \S+\. Review by angles 10, 10, minimum 10\. No person/,
  )
})

it('goes on from the round where its controller was killed', async () => {
  const { f, slug } = await held()
  const plan = told({ tests: { hangs: 1 } })
  const client = await crashDuring('none', ['run', slug], f.root, f.environment(plan))
  expect(commits(f)).toBe(0)
  const { code, result } = await f.invoke(['run', slug], plan)
  expect(code, JSON.stringify(result.stop)).toBe(0)
  expect(alive(client)).toBe(false)
  expect(asked(f).sort()).toEqual(['correctness', 'tests', 'tests'])
  expect(rounds(f)).toHaveLength(1)
  expect(commits(f)).toBe(1)
}, 20_000)

it('refuses a commit that comes early, and a model that accepts or allows itself more', async () => {
  const { f, slug } = await held()
  const calls = [
    ['build', 'commit', slug, '--message', 'fix(titles): early'],
    ['review', 'accept', slug, '--note', 'Fine.'],
  ]
  const WL_TEST_HELD = JSON.stringify([{ calls }])
  const { result } = await f.invoke(['run', slug], {
    ...finds(true),
    WL_TEST_HELD,
    WL_TEST_HASTY: '1',
  })
  const early = heard(f).find((entry) => 'early' in entry)
  expect(early).toMatchObject({ early: 1 })
  expect(early.said).toContain('end the turn here')
  expect(heard(f).filter(({ called }) => called)).toMatchObject([{ status: 1 }, { status: 3 }])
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

it('keeps the minimum that it started with', async () => {
  const { f, slug } = await held()
  await f.invoke(['config', 'set', 'review-rounds', '1', '--user'])
  await f.invoke(['run', slug], finds())
  await f.invoke(['config', 'set', 'review-minimum', '1', '--user'])
  await f.invoke(['config', 'set', 'review-angles', 'security', '--user'])
  const { result } = await f.invoke(['build', 'finish', slug])
  expect(result).toMatchObject({ next: null, review: { standing: 'stopped', minimum: 10 } })
  expect(stateOf(f, slug).gate?.angles.map(({ angle }) => angle)).toEqual(['correctness', 'tests'])
})

it('shows the person only a result that passed, when they approve it', async () => {
  const f = await fixture('spec-and-result')
  await grant(f, 'draft', '--points', 'spec', '--attempts', '3', '--hours', '1')
  const { slug } = (await f.invoke(idea)).result
  await minimum(f)
  const { result } = await f.invoke(['run', slug, '--reply', APPROVE], finds(true))
  expect(result.stop, JSON.stringify(result.stop)).toMatchObject({
    reason: 'person',
    step: 'build',
  })
  expect(result.stop.message).toContain('needs a person’s review or approval')
  expect(rounds(f).at(-1)).toMatchObject({ round: 2, passed: true })
  expect(commits(f)).toBe(0)
  const on = await f.invoke(['run', slug, '--reply', 'I approve the checked result.'])
  expect(on.result.endpoint, JSON.stringify(on.result.stop)).toBe('draft')
  expect(rounds(f)).toHaveLength(2)
})
