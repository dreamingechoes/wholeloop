// A policy follows the approved steps, and believes only what the flag says after each one (#647).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { appendEvent } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'
import { followed } from './policy-fixture.js'

const project = followed()

it('goes through the steps up to what was granted, each one after its time and its numbers', async () => {
  const f = await project(50)
  await f.pass()
  expect([f.exposed(), f.asked()]).toEqual(['10%', ['checkout 10']])
  await f.pass(2)
  expect(f.exposed()).toBe('10%')
  await f.pass(23)
  expect([f.exposed(), f.asked()]).toEqual(['50%', ['checkout 10', 'checkout 50']])
  const { rollout, laterDecisions } = f.run()
  const { id } = JSON.parse((await f.invoke(['policy', 'show', '--json'])).out).policy
  expect(rollout.steps).toMatchObject([
    { exposure: { percent: 10, evidence: 'observed' }, policy: id },
    {
      ...{ step: 2, decision: 'widen', policy: id },
      exposure: { percent: 50, evidence: 'observed' },
      numbers: expect.arrayContaining([
        expect.objectContaining({ kind: 'guardrail', value: '1 %', evidence: 'observed' }),
      ]),
    },
  ])
  expect(laterDecisions).toMatchObject([
    { point: 'expose', id },
    { point: 'expose', evidence: expect.stringContaining('from 10% to 50%') },
  ])
  expect((await f.invoke(['policy', 'report'])).out).toContain('flag.checkout from 10% to 50%')

  // What the grant does not cover is the person's, and they hear it once.
  await f.pass(30)
  await f.pass(30)
  expect(f.exposed()).toBe('50%')
  expect(f.told().filter((line) => line.includes('may give up to 50%'))).toHaveLength(1)
  expect((await f.invoke(['status'])).out).toContain('waits for you')

  // The message of the step is ready, and nobody sent it.
  expect(rollout.sent).toEqual([])
  expect((await f.invoke(['factory', 'report'])).out).toContain(
    'A message for support waits for you',
  )
  const shown = await f.invoke(['rollout', SLUG])
  expect(shown.out).toContain('Checkout will reach 50% of readers.')
  expect(shown.out).toContain(`--sent support --note`)
}, 60_000)

it('does not count a command that ended well and changed nothing', async () => {
  const f = await project()
  await f.bind(
    'flag.checkout',
    'cat "$EXPOSURE_FILE"',
    ...['--change', 'echo "{flag} {percent}" >> "$TEMPLATE_RAN"'],
  )
  await f.grant()
  await f.pass()
  await f.pass()
  expect(f.asked()).toEqual(['checkout 10'])
  expect(f.run().rollout).toMatchObject({
    steps: [],
    pending: { percent: 10, failed: { reason: expect.stringContaining('ended well') } },
  })
  expect(f.told().filter((line) => line.includes('the flag says 0%'))).toHaveLength(1)
  // The person corrected it and says that the factory goes on.
  await f.start()
  await f.pass()
  expect(f.asked()).toHaveLength(2)
}, 60_000)

it('needs a new grant for another command, and moves no other flag', async () => {
  const f = await project()
  await f.bind('flag.other', 'echo 0%', '--change', 'echo {flag} {percent}')
  await f.bind('flag.checkout', 'cat "$EXPOSURE_FILE" ', '--change', 'echo {flag} {percent} >&2')
  await f.pass()
  expect([f.exposed().trim(), f.asked()]).toEqual(['0%', []])
  expect(f.told().join()).toContain('not the ones that the policy was granted with')
  const other = await project(100, 'checkout')
  await other.bind('flag.other', 'echo 0%', '--change', 'echo {flag} {percent}')
  await other.invoke([
    ...['policy', 'grant', '--until', 'exposed', '--points', 'release,expose'],
    ...['--expose', 'other=100'],
  ])
  await other.pass()
  expect(other.asked()).toEqual([])
}, 60_000)

it('reads the flag first after an interruption, and takes a step only once', async () => {
  for (const applied of [true, false]) {
    const f = await project()
    const { rollout, id } = f.run()
    const { policy } = JSON.parse((await f.invoke(['policy', 'show', '--json'])).out)
    // The pass ended after it recorded what it was going to do.
    const pending = {
      ...{ id: 'rollout-cut', step: 1, decision: 'widen' as const, note: 'Good numbers.' },
      ...{ percent: 10, change: 'false', messages: [], evidence: 'prepared' as const },
      policy: policy.id,
    }
    appendEvent(f.store, id, f.repo, {
      type: 'rollout.updated',
      rollout: { ...rollout, due: 'apply', pending },
    })
    if (applied) f.expose('10%')
    await f.pass()
    expect(f.asked()).toEqual(applied ? [] : ['checkout 10'])
    expect(f.run().rollout).toMatchObject({
      ...{ pending: null, exposure: { percent: 10 } },
      // A step that was not taken is decided again, with its numbers of now.
      steps: [{ id: applied ? 'rollout-cut' : expect.any(String), policy: policy.id }],
    })
  }
}, 60_000)

it('leaves the decision with a person when the repository says so', async () => {
  const f = await project()
  await f.invoke(['config', 'set', 'policy-person', 'expose'])
  const report = await f.pass()
  expect(f.asked()).toEqual([])
  expect(JSON.stringify(report)).toContain('leave each step of a rollout with a person')
  expect(readFileSync(join(f.repo, '.wholeloop', 'config.json'), 'utf8')).toContain('expose')
}, 60_000)
