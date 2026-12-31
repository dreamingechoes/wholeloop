// Both commands and the controller must pin the same checked tree before publication.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { type AngleReview, resultOf } from '../../src/review/score.js'
import { readQa } from '../../src/state/qa.js'
import { alive, crashDuring } from '../helpers/crash.js'
import { titleTests } from '../helpers/flow.js'
import { FOUND, finds } from '../run/held-fixture.js'
import { ready, stateOf } from '../run/review-fixture.js'
import { heard } from './angles-fixture.js'
import { failure, ok } from './qa-fixture.js'
import { enabled, evidence } from './qa-gate-fixture.js'

it('reads the checked build again after a review correction and pins its commit', async () => {
  const { f, slug } = await enabled('each')
  await f.invoke(['config', 'set', 'qa-tests-model', 'fixture/coverage', '--user'])
  const result = await f.invoke(['run', slug], { ...evidence(), ...finds(true) })
  const run = stateOf(f, slug)
  expect(run.commit, JSON.stringify(result.result.stop)).toBeTruthy()
  expect(run.gate?.qa?.reviews.map((x) => x.tree)).toEqual(run.gate?.reviews.map((x) => x.tree))
  const tested = expect.objectContaining({
    model: 'fixture/coverage',
    readings: ['QA tests'],
    turns: 2,
  })
  expect(result.result.models).toContainEqual(tested)
  expect((await f.invoke(['cost', slug])).result.models).toContainEqual(tested)
  expect(await f.text(['cost', slug])).toContain('fixture/coverage (QA tests)')
  expect(run.gate?.qa?.reviews).toHaveLength(2)
  expect(run.gate?.qa?.reviews.at(-1)?.tree).toBe(run.committedTree)
})

it('replays the demonstrated assertion before fresh readings, then corrects and commits', async () => {
  const { f, slug } = await enabled()
  const command = 'grep -q correction titles.js'
  const { result } = await f.invoke(['run', slug], evidence({ ...failure, command }))
  const run = stateOf(f, slug)
  expect(run.commit, JSON.stringify(result.stop)).toBeTruthy()
  expect(run.gate?.qa?.reviews.map((x) => x.passed)).toEqual([false, true])
  const log = readFileSync(f.log, 'utf8')
  expect(log).toContain('Output (exit 1)')
  expect(log).toContain('Earlier evidence')
  expect(
    run.headless?.turns.filter((turn) => turn.review?.startsWith('qa-')).length,
  ).toBeGreaterThan(4)
})

it('leaves no round when the project has no usable reader', async () => {
  const { f, slug } = await enabled()
  const { result } = await f.invoke(['run', slug], evidence({ ...ok, evidence: '' }))
  const run = stateOf(f, slug)
  expect(run.commit).toBeNull()
  expect(run.gate?.qa?.used).toBe(0)
  expect(result.stop.message).toMatch(/restore/i)
})

it('names the open criterion to the code review and the host', async () => {
  const { f, slug } = await enabled()
  const { result } = await f.invoke(['run', slug], evidence({ ...ok, status: 'cannot tell' }))
  const run = stateOf(f, slug)
  expect(run.commit, JSON.stringify(result.stop)).toBeTruthy()
  const answer = run.gate?.qa?.reviews.at(-1)
  const report = readQa(f.store, f.root).find((item) => item.id === answer?.review)?.report
  expect(report?.state).toBe('unproven')
  expect(heard(f).find((entry) => entry.angle === 'correctness')?.prompt).toContain(
    'Unproven criterion',
  )
  const raw = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(raw).toContain('No conclusive evidence for')
  expect(raw).toContain(report?.criteria[0]?.criterion)
  expect(raw).not.toContain('Part 1')
  expect(heard(f).find((entry) => entry.angle === 'correctness')?.prompt).not.toContain(
    'Compare each requirement',
  )
})

it('keeps only one assignment per line with both scores', () => {
  const angles = ['first', 'second'].map((angle) => ({
    angle,
    read: true,
    findings: [
      {
        level: 'important' as const,
        file: 'titles.js',
        line: 3,
        note: angle,
        verdict: 'confirmed' as const,
        number: 1,
      },
    ],
  }))
  const result = resultOf(angles as AngleReview[], true)
  expect(result.findings).toHaveLength(1)
  expect(result.findings[0]?.angle).toBe('first, second')
  expect(result.scores.map((entry) => entry.score)).toEqual([8, 8])
})

it('refuses release to the commit in a session before both questions are answered', async () => {
  const { f, slug } = await enabled()
  await f.invoke(['build', 'start', slug])
  const work = stateOf(f, slug).worktree
  const folder = work ? join(f.root, work) : f.root
  const write = () =>
    writeFileSync(
      join(folder, 'titles.js'),
      "module.exports = value => value.trim().replace(/ +/g, ' ')\n",
    )
  write()
  writeFileSync(
    join(folder, 'titles.test.js'),
    titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
  )
  const check = () => f.invoke(['check', '--for', slug])
  const commit = () =>
    f.invoke(['build', 'commit', slug, '--message', 'fix(titles): collapse spaces'])
  expect((await check()).code).toBe(0)
  expect((await commit()).result.next).toContain('wl qa run')
  expect((await f.invoke(['review', 'run', slug], evidence())).code).toBe(3)
  expect((await f.invoke(['qa', 'run', slug], evidence())).code).toBe(0)
  const spent = (await f.invoke(['cost', slug])).result.models
  expect(spent).toContainEqual(
    expect.objectContaining({ readings: expect.arrayContaining(['QA tests', 'QA criteria']) }),
  )
  appendFileSync(join(folder, 'titles.js'), '// Different files.\n')
  expect((await commit()).code).toBe(3)
  expect((await check()).code).toBe(0)
  expect((await f.invoke(['review', 'run', slug], evidence())).code).toBe(3)
  expect((await f.invoke(['qa', 'run', slug], evidence())).code).toBe(0)
  expect((await f.invoke(['review', 'run', slug], evidence())).code).toBe(0)
  expect((await commit()).code).toBe(0)
})

it('resumes a killed reading with the completed division and charges every replacement', async () => {
  const { f, slug } = await enabled()
  const args = evidence()
  const hang = {
    ...args,
    WHOLELOOP_TEST_QA: JSON.stringify({ ...JSON.parse(args.WHOLELOOP_TEST_QA), hang: 'reader-1' }),
  }
  const pid = await crashDuring('none', ['run', slug], f.root, f.environment(hang))
  expect(stateOf(f, slug).commit).toBeNull()
  const done = await f.invoke(['run', slug], args)
  expect(done.code, JSON.stringify(done.result.stop)).toBe(0)
  expect(alive(pid)).toBe(false)
  const history = readQa(f.store, f.root)
  expect(history).toHaveLength(1)
  const record = history[0]
  expect(record?.tasks.find((task) => task.name === 'split')?.turns).toHaveLength(1)
  expect(record?.tasks.find((task) => task.name === 'reader-1')?.turns).toHaveLength(2)
  const turns = stateOf(f, slug).headless?.turns.filter((turn) => turn.review === record?.id)
  expect(turns?.filter((turn) => turn.interrupted)).toHaveLength(1)
  expect(turns?.length).toBe(record?.report?.turns.length)
  expect(turns?.map((turn) => turn.angle)).toContain('tests')
})

it('asks nothing when it is off', async () => {
  const { f, slug } = await ready()
  const { result } = await f.invoke(['run', slug], {})
  expect(stateOf(f, slug).gate).toBeUndefined()
  expect(readQa(f.store, f.root)).toHaveLength(0)
  expect(stateOf(f, slug).commit, JSON.stringify(result.stop)).toBeTruthy()
})

it('reads the code before committing an enabled change without an explicit minimum', async () => {
  const { f, slug } = await ready()
  await f.invoke(['config', 'set', 'qa', 'on', '--user'])
  await f.invoke(['config', 'set', 'qa-readers', '1', '--user'])
  await f.invoke(['config', 'set', 'review-angles', 'correctness,tests', '--user'])
  const { result } = await f.invoke(['run', slug], evidence())
  const run = stateOf(f, slug)
  expect(run.gate?.minimum, JSON.stringify(result.stop)).toBe(0)
  expect(run.gate?.qa?.reviews[0]?.tree).toBe(run.committedTree)
  expect(run.gate?.reviews[0]?.tree).toBe(run.committedTree)
  expect(run.commit).toBeTruthy()
})

it('charges failed replies before the policy admits another QA turn', async () => {
  const { f, slug } = await enabled()
  const wrong = evidence({ ...ok, evidence: '' })
  const { result } = await f.invoke(['run', slug], wrong)
  expect(result.stop.reason).toBe('refused')
  const turns = stateOf(f, slug).headless?.turns.filter((turn) => turn.review?.startsWith('qa-'))
  expect(turns?.map((turn) => turn.angle)).toEqual(['split', 'reader-1', 'reader-1', 'tests'])
  expect(turns?.every((turn) => turn.seconds > 0 && turn.tokens !== null)).toBe(true)
  expect(stateOf(f, slug).gate?.qa?.used).toBe(0)
})

it('tells the next review what the last one found, and asks whether it is solved', async () => {
  const { f, slug } = await enabled()
  const { result } = await f.invoke(['run', slug], { ...evidence(), ...finds(false) })
  const later = heard(f).filter((entry) => entry.angle === 'correctness')[1]
  expect(later?.prompt).toContain(FOUND.note)
  // The reader found nothing new, and the second one says that the problem is still there.
  expect(stateOf(f, slug).commit).toBeNull()
  expect(result.stop).toMatchObject({ reason: 'person', held: true })
})

it('keeps both problems of one line', () => {
  const angles = ['first', 'second'].map((angle) => ({
    ...{ angle, read: true },
    findings: [
      {
        ...{ level: 'important', file: 'titles.js', line: 3, note: `The ${angle} problem.` },
        ...{ verdict: 'confirmed', number: 1 },
      },
    ],
  }))
  const [found, ...others] = resultOf(angles as AngleReview[], true).findings
  expect(others).toHaveLength(0)
  expect(found?.note).toBe('The first problem. second: The second problem.')
})
