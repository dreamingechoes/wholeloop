// Compare the work itself across fresh checkouts. Identifiers and clocks belong to each run.
import { expect, it } from 'vitest'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, eventsOf, grant, only } from './recovery-fixture.js'

async function path(choice: 'unset' | 'setting' | 'flag') {
  const f = await fixture()
  if (choice === 'setting')
    expect((await f.invoke(['config', 'set', 'flow', 'light', '--user'])).code).toBe(0)
  await grant(f, 'built')
  const first = await f.invoke(choice === 'flag' ? [...idea, '--flow', 'light'] : idea)
  expect(first.result.stop).toMatchObject({ reason: 'person', step: 'plan' })
  const done = await f.invoke(['run', only(f).slug, '--reply', APPROVE])
  expect(done.result.endpoint, JSON.stringify(done.result).slice(-470)).toBe('built')
  expect(only(f).commit).toBeTruthy()
  return eventsOf(f).map((e) => e.type)
}

it('records the same work with light and without a choice', async () => {
  const original = await path('unset')
  expect(original).toContain('build.committed')
  expect(original).not.toContain('build.reviewed')
  expect(await path('setting')).toEqual(original)
  expect(await path('flag')).toEqual(original)
})
