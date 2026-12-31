// An existing change and a new one can legitimately differ in the same folder.
import { expect, it } from 'vitest'
import { fixture, idea } from './headless-fixture.js'
import { eventsOf, grant, only } from './recovery-fixture.js'

it('shows the pinned phases in text and JSON without starting a turn or appending events', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  await f.invoke([...idea, '--flow', 'full'])
  const { slug } = only(f)
  await f.invoke(['config', 'set', 'flow', 'light', '--shared'])
  await f.invoke(['config', 'set', 'plan-minimum', '10', '--user'])
  const before = eventsOf(f)
  expect((await f.invoke(['flow'])).result.flow).toBe('light')
  const result = await f.invoke(['flow', slug])
  expect(result.result).toMatchObject({ flow: 'full', slug })
  expect(result.result).not.toHaveProperty('sourceFile')
  expect(result.result.phases.map(({ value }: { value: string | number }) => value)).toEqual([
    'on',
    8,
    'standard',
    'on',
    8,
  ])
  expect(result.result.phases[1].readers).toHaveLength(3)
  expect(result.result.phases[3].readers).toHaveLength(3)
  expect(result.result.phases[4].readers).toHaveLength(4)
  const text = await f.text(['flow', slug])
  expect(text).toContain(`Flow: full (${slug})`)
  expect(text).toMatch(/Plan +.*plan-minimum=8 \(flow\)/)
  expect(text).toMatch(/Review +.*review-minimum=8 \(flow\)/)
  expect(text).toMatch(/Research +.*research-angles=on/)
  expect(text).toMatch(/QA +.*qa=on/)
  expect(eventsOf(f)).toEqual(before)
})

it('rejects unknown or extra names instead of showing the current configuration', async () => {
  const f = await fixture()
  expect((await f.invoke(['flow', 'missing'])).code).toBe(3)
  expect((await f.invoke(['flow', 'one', 'two'])).code).toBe(2)
})

it('notes the same writer and reader once, matching the phase and the resolved model', async () => {
  const f = await fixture()
  const set = async (key: string, value: string) => {
    expect((await f.invoke(['config', 'set', key, value, '--user'])).code).toBe(0)
  }
  await set('flow', 'full')
  const noted = async () =>
    (await f.invoke(['flow'])).result.phases
      .filter((phase: { sameModel?: boolean }) => phase.sameModel)
      .map((phase: { name: string }) => phase.name)
  expect(await noted()).toEqual(['Plan', 'QA', 'Review'])
  const text = await f.text(['flow'])
  expect(text.match(/The same model writes and reads.*/g)).toEqual([
    'The same model writes and reads in Plan, QA and Review.',
  ])
  await set('plan-model', 'writer')
  expect(await noted()).toEqual(['QA', 'Review'])
  await set('review-model', 'different')
  expect(await noted()).toEqual([])
  expect(await f.text(['flow'])).not.toContain('The same model writes and reads')
  await set('qa-tests-model', 'other/LOCAL')
  expect(await noted()).toEqual(['QA'])
  expect(await f.text(['flow'])).toContain('QA tests: other/LOCAL')
  await set('qa-tests-model', 'coverage')
  await set('qa-refute-model', 'local')
  expect(await noted()).toEqual(['QA'])
  await set('qa', 'off')
  await set('review-minimum', 'none')
  await set('run-review', 'on')
  await set('review-model', 'local')
  expect(await noted()).toEqual(['Review'])
  await set('run-review', 'off')
  expect(await noted()).toEqual([])
})
