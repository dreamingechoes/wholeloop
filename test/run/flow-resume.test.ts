// A later session must not reinterpret a plan when a project changes its preset.
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { person, usedRepository } from '../helpers/own-folder.js'
import { fixture, idea } from './headless-fixture.js'
import { grant, only, rewrite } from './recovery-fixture.js'
import { ready, stateOf } from './review-fixture.js'

it.each(['full', 'light'])('keeps %s in a new session until the build starts', async (flow) => {
  const who = person()
  const root = await usedRepository(who)
  const set = (key: string, value: string) => who.wl(root, 'config', 'set', key, value, '--user')
  await set('flow', flow)
  await set('plan-minimum', 'none')
  const started = JSON.parse(
    await who.wl(root, 'plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces', '--json'),
  )
  writeFileSync(started.spec, SPEC)
  await who.wl(root, 'plan', 'approve', SLUG)
  await set('flow', flow === 'full' ? 'light' : 'full')
  await who.wl(root, 'build', 'start', SLUG)
  await set('plan-minimum', '10')
  await set('review-minimum', '10')
  await set('qa', flow === 'full' ? 'off' : 'on')
  const shown = JSON.parse(await who.wl(root, 'flow', SLUG, '--json'))
  expect(shown.phases[1]).toMatchObject({ setting: 'plan-minimum', value: 'none' })
  expect(shown.phases[3].value).toBe(flow === 'full' ? 'on' : 'off')
  expect(shown.phases[4].readers).toHaveLength(flow === 'full' ? 4 : 0)
  const run = findRun(who.store, root, SLUG)
  expect(run?.flow).toBe(flow)
  if (flow === 'full') expect(run?.gate).toMatchObject({ minimum: 8, qa: { mode: 'whole' } })
  else expect(run?.gate).toBeUndefined()
})

it('recovers the initial selector from the record when a controller starts again', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  await f.invoke(['config', 'set', 'plan-minimum', 'none', '--user'])
  await f.invoke([...idea, '--flow', 'full'])
  expect(only(f).flow).toBe('full')
  await f.invoke(['config', 'set', 'flow', 'light', '--user'])
  const { slug } = only(f)
  await f.invoke(['plan', 'approve', slug])
  await f.invoke(['build', 'start', slug])
  expect(only(f).gate?.minimum).toBe(8)
})

it('lets earlier records without the field read the current settings', async () => {
  const { f, slug } = await ready()
  rewrite(f, (events) =>
    events.map((event) => {
      if (event.type === 'plan.started') delete event.flow
      return event
    }),
  )
  expect(stateOf(f, slug).flow).toBeUndefined()
  await f.invoke(['config', 'set', 'flow', 'full', '--user'])
  await f.invoke(['build', 'start', slug])
  expect(stateOf(f, slug).gate?.qa?.mode).toBe('whole')
})
