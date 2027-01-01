// Only the person can go on with a demonstrated failure, and each choice has to let the build advance.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { finds } from '../run/held-fixture.js'
import { grant } from '../run/recovery-fixture.js'
import { stateOf } from '../run/review-fixture.js'
import { failure } from './qa-fixture.js'
import { enabled, evidence } from './qa-gate-fixture.js'

it('stops at the limit and rejects an unattended acceptance', async () => {
  const { f, slug } = await enabled('on', 1)
  // The widest policy there is: it approves the spec and the result, and goes as far as a ready change.
  await grant(f, 'ready', '--points', 'spec,result', '--attempts', '9')
  const result = await f.invoke(['run', slug], evidence({ ...failure, command: 'test -f fixed' }))
  expect(stateOf(f, slug).commit, result.err).toBeNull()
  expect(stateOf(f, slug).headless?.stop, JSON.stringify(result.result.stop)).toMatchObject({
    reason: 'person',
    held: true,
  })
  expect(
    (await f.invoke(['review', 'accept', slug, '--note', 'skip'], { WHOLELOOP_HEADLESS: 'turn' }))
      .code,
  ).not.toBe(0)
  expect(stateOf(f, slug).gate?.qa?.accepted).toBeUndefined()
  expect(await f.text(['build', 'finish', slug])).toContain('test -f fixed')
})

it('stops after the same evidence survives a correction and records a personal waiver', async () => {
  const { f, slug } = await enabled()
  const { result } = await f.invoke(
    ['run', slug],
    evidence({ ...failure, command: 'test -f fixed' }),
  )
  expect(result.stop).toMatchObject({ reason: 'person', held: true })
  const qa = stateOf(f, slug).gate?.qa
  expect(qa?.stopped).toBe('no progress')
  expect(qa?.used).toBe(2)
  expect(qa?.reviews[1]?.findings[0]?.angle).toBe('reader-1')
  expect(qa?.reviews[1]?.findings).toHaveLength(1)
  const extension = await f.invoke(['build', 'start', slug, '--review-rounds', '6'], {
    WHOLELOOP_HEADLESS: 'turn',
  })
  expect(extension.code).not.toBe(0)
  expect(stateOf(f, slug).gate?.qa?.rounds).toBe(4)
  const allowed = await f.invoke([
    'review',
    'accept',
    slug,
    '--note',
    'The person handles this case.',
  ])
  expect(allowed.code, allowed.err).toBe(0)
  const done = await f.invoke(['run', slug], evidence())
  expect(stateOf(f, slug).commit, JSON.stringify(done.result.stop)).toBeTruthy()
  expect(stateOf(f, slug).gate?.qa?.accepted?.note).toBe('The person handles this case.')
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain('The person handles this case.')
  expect(body).not.toContain('test -f fixed')
  expect(body).toContain('## Recorded work')
  // The host can only see phases already saved when the description was written.
  const flow = await f.invoke(['flow', slug])
  const view = await f.invoke(['view'])
  const work = view.result.work.find((item: { slug: string }) => item.slug === slug)
  expect(work.history).toEqual(flow.result.history)
  expect(work.history).toEqual(done.result.history)
  expect(work.history.filter((row: { phase: string }) => row.phase === 'QA')).toHaveLength(2)
  for (const row of work.history) {
    if (row.phase === 'Pull request') continue
    expect(body).toContain(`| ${row.phase} ${row.round} |`)
    expect(body).toContain(row.result)
    for (const reader of row.readers) expect(body).toContain(reader)
  }
  expect(body).toContain('accepted by the person')
  expect(body).toContain('| Criterion | Answer | Evidence |')
  expect(body).toContain('not met')
  expect(body).toContain('exit 1')
})

it('takes a demonstrated case back to planning when the approved text prevents a correction', async () => {
  const { f, slug } = await enabled()
  const { result } = await f.invoke(['run', slug], {
    ...evidence({ ...failure, command: 'test -f fixed' }),
    WHOLELOOP_TEST_HELD: JSON.stringify([
      { spec: { 1: 'The spec forbids a file with this name.' } },
    ]),
  })
  expect(stateOf(f, slug).commit).toBeNull()
  expect(result.stop.message).toContain('The spec forbids a file with this name.')
  expect(stateOf(f, slug).gate?.qa?.reviews[0]?.answers[0]).toMatchObject({ spec: true })
})

it('allows a personal extension without spending the code review allowance', async () => {
  const { f, slug } = await enabled('on', 1)
  const args = evidence({ ...failure, command: 'grep -q correction titles.js' })
  const before = await f.invoke(['run', slug], args)
  expect(before.result.stop).toMatchObject({ reason: 'person', held: true })
  const extend = ['build', 'start', slug, '--review-rounds', '3']
  await refusedElsewhere('build/start-options 1', extend, { cwd: f.root, env: f.environment() })
  expect(stateOf(f, slug).gate?.qa?.rounds).toBe(1)
  const more = await f.invoke(extend)
  expect(more.code, more.err).toBe(0)
  const done = await f.invoke(['run', slug], args)
  const run = stateOf(f, slug)
  expect(run.commit, JSON.stringify(done.result.stop)).toBeTruthy()
  expect(run.gate?.qa?.reviews.map((x) => x.round)).toEqual([1, 2])
  expect(run.gate?.rounds).toBe(3)
  expect(run.gate?.reviews.map((x) => x.round)).toEqual([1])
})

it('gives more rounds to acceptance when a correction of the review used the last one', async () => {
  const { f, slug } = await enabled('on', 1)
  const args = { ...evidence(), ...finds(true) }
  const { result } = await f.invoke(['run', slug], args)
  expect(result.stop).toMatchObject({ reason: 'person', held: true })
  expect(result.stop.next).toContain('--review-rounds 2')
  expect((await f.invoke(['build', 'start', slug, '--review-rounds', '2'])).code).toBe(0)
  expect(stateOf(f, slug).gate).toMatchObject({ rounds: 3, qa: { rounds: 2 } })
  const done = await f.invoke(['run', slug], args)
  expect(stateOf(f, slug).commit, JSON.stringify(done.result.stop)).toBeTruthy()
})

it('keeps what acceptance said when the person accepts the review of the same files', async () => {
  const { f, slug } = await enabled()
  await f.invoke(['config', 'set', 'review-rounds', '1', '--user'])
  await f.invoke(['run', slug], { ...evidence(), ...finds(true) })
  expect(stateOf(f, slug).gate?.stopped).toBe('rounds')
  expect((await f.invoke(['review', 'accept', slug, '--note', 'It is fine.'])).code).toBe(0)
  const done = await f.invoke([
    ...['build', 'commit', slug, '--message', 'fix(titles): collapse spaces'],
  ])
  expect(done.code, done.err).toBe(0)
  expect(stateOf(f, slug).gate?.qa?.reviews).toHaveLength(1)
})
