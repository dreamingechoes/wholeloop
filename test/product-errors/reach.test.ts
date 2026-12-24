// An error is new when it was first seen after the change reached people.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { firstExposure, reached } from '../../src/product-errors/reach.js'
import type { RolloutState } from '../../src/rollout/state.js'
import type { RunEvent } from '../../src/state/events.js'
import { findRun } from '../../src/state/runs.js'
import { scoped } from '../helpers/scopes.js'
import { entry, fixture, NEW, OLD, SLUG } from './fixture.js'

type Step = RolloutState['steps'][number]
const at = (minute: number) => `2027-01-11T10:${String(minute).padStart(2, '0')}:00.000Z`
const step = (id: string, percent: number, minute: number) =>
  ({ id, at: at(minute), exposure: { percent } }) as Step
const update = (minute: number, rollout: object) =>
  ({
    type: 'rollout.updated',
    at: at(minute),
    rollout: { exposure: { percent: 0 }, pending: null, steps: [], ...rollout },
  }) as unknown as RunEvent
const [none, first, back] = [step('none', 0, 1), step('first', 10, 5), step('back', 0, 20)]
const prepared = update(3, { pending: { id: 'first' } })

it.each<[string, RunEvent[], string | null]>([
  ['before any step', [update(0, {})], null],
  ['with a step prepared and not applied', [update(0, {}), prepared], null],
  // The person changes the flag after this moment, and says so later.
  ['after the first step', [update(0, {}), prepared, update(5, { steps: [first] })], at(3)],
  ['after going back to 0%', [prepared, update(20, { steps: [first, back] })], at(3)],
  [
    'after a step at 0%',
    [update(1, { steps: [none] }), update(5, { steps: [none, first] })],
    at(1),
  ],
  [
    'after adopting a change that nobody prepared',
    [
      update(2, {}),
      update(4, { exposure: { percent: 10 }, drift: { recorded: 0, observed: 10 } }),
      update(5, { steps: [first] }),
    ],
    at(2),
  ],
])('starts %s', (_name, history, since) => {
  expect(firstExposure(history)).toBe(since)
})

it('separates what a flagged change brought from what was there', async () => {
  const f = await fixture({ widened: false })
  const scope = { root: f.repo, store: f.store, run: f.state() }
  // It is behind its flag, so it has not reached anybody and the tracker is not asked.
  expect(reached(scope).since).toBeNull()
  f.answers(entry('E-1', 1))
  expect((await f.invoke(['rollout', SLUG])).out).not.toContain('E-1')
  expect((await f.invoke(['learn', SLUG, '--errors'])).err).toContain('has not reached anybody yet')
  expect(f.readings()).toEqual([])
  await f.step(25)
  f.answers(entry('E-1', 1, { firstSeen: NEW }), entry('E-2', 1, { firstSeen: OLD }))
  const { out } = await f.invoke(['rollout', SLUG])
  expect(out).toContain('E-1')
  expect(out).not.toContain('E-2')
  expect(out).toContain('Seen before: 1 error, not shown.')
  // They are still new when the change is taken back.
  await f.step(0, 'rollback')
  expect((await f.invoke(['rollout', SLUG])).out).toContain('E-1')
})

it('counts each scope of an initiative from its own first step', async () => {
  const f = await scoped()
  const { wl, start, release, store, repo, dir } = f
  for (const slug of ['signup-form', 'confirm-address', 'send-digest']) {
    await start(slug)
    expect((await release(slug)).code).toBe(0)
  }
  const since = (slug: string) => {
    const run = findRun(store, repo, slug)
    if (!run) throw new Error(slug)
    return reached({ root: repo, store, run }).since
  }
  expect([since('email-signup'), since('weekly-digest')]).toEqual([null, null])
  expect((await wl('rollout', 'email-signup', '--decision', 'widen', '--note', 'Go.')).code).toBe(0)
  writeFileSync(join(dir, 'email-signup'), '25%\n')
  expect((await wl('rollout', 'email-signup', '--applied')).code).toBe(0)
  expect(since('email-signup')).toMatch(/^\d{4}-/)
  // A slice of it reached people at the same moment, and the other scope has reached nobody.
  expect(since('signup-form')).toBe(since('email-signup'))
  expect(since('weekly-digest')).toBeNull()
})
