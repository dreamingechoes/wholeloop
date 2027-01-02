// What a reading of QA leaves when it is off, ends suddenly or answers badly, and what the review hears of it.
import { expect, it } from 'vitest'
import { readQa } from '../../src/state/qa.js'
import { alive, crashDuring } from '../helpers/crash.js'
import { FOUND, finds } from '../run/held-fixture.js'
import { ready, stateOf } from '../run/review-fixture.js'
import { heard } from './angles-fixture.js'
import { ok } from './qa-fixture.js'
import { enabled, evidence } from './qa-gate-fixture.js'

it('leaves no round when the project has no usable reader', async () => {
  const { f, slug } = await enabled()
  const { result } = await f.invoke(['run', slug], evidence({ ...ok, evidence: '' }))
  const run = stateOf(f, slug)
  expect(run.commit).toBeNull()
  expect(run.gate?.qa?.used).toBe(0)
  expect(result.stop.message).toMatch(/restore/i)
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
