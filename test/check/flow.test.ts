// A preset must leave room for every explicit choice, including a refusal.
import { expect, it } from 'vitest'
import { settingIn, settingValues } from '../../src/check/settings.js'
import { buildGate, researchWays, specGate } from '../../src/run/clients.js'
import { person } from '../helpers/own-folder.js'
import { tempRepo } from '../helpers/temp.js'

it('supplies only missing defaults and identifies their source', () => {
  const full = settingValues({ flow: 'full' })
  expect(
    Object.fromEntries(
      full.filter((item) => item.source === 'flow').map((item) => [item.key, item.value]),
    ),
  ).toEqual({
    'research-angles': 'on',
    'plan-minimum': 8,
    qa: 'on',
    'review-minimum': 8,
  })
  expect(settingIn({ flow: 'full' }, 'qa')).toBeUndefined()
})

it.each([
  ['qa', 'off'],
  ['plan-minimum', 'none'],
  ['review-minimum', 9],
  ['research-angles', 'off'],
])('keeps an explicit %s', (key, value) => {
  expect(settingValues({ flow: 'full', [key]: value })).toContainEqual({
    key,
    value,
    source: 'file',
  })
})

it('preserves every other default under light', () => {
  const defaults = settingValues(null)
  expect(defaults).toContainEqual({ key: 'flow', value: 'light', source: 'default' })
  expect(settingValues({ flow: 'light' }).filter((item) => item.key !== 'flow')).toEqual(
    defaults.filter((item) => item.key !== 'flow'),
  )
})

const places = ['--shared', '--project', '--user']
it.each(places.flatMap((flow) => places.map((choice) => [flow, choice])))(
  'uses flow from %s and explicit settings from %s',
  async (flow, choice) => {
    const who = person()
    const root = tempRepo()
    const set = (place: string, key: string, value: string) =>
      who.wl(root, 'config', 'set', key, value, ...(place === '--project' ? [] : [place]))
    const build = () => who.here(() => buildGate(root, who.store, who.env))
    const plan = () => who.here(() => specGate(root, who.store, who.env))
    const research = () => who.here(() => researchWays(root, who.store))
    await set(flow, 'flow', 'full')
    expect(research().on).toBe(true)
    expect(plan()).toMatchObject({ minimum: 8, from: 'flow' })
    expect(build()).toMatchObject({ minimum: 8, from: 'flow', qa: { mode: 'whole' } })
    await set(choice, 'qa', 'off')
    await set(choice, 'research-angles', 'off')
    await set(choice, 'review-minimum', 'none')
    await set(choice, 'plan-minimum', 'none')
    expect(research().on).toBe(false)
    expect(plan()).toBeNull()
    expect(build()).toBeNull()
    await set('--shared', 'review-minimum', '10')
    await set('--shared', 'plan-minimum', '9')
    await set('--user', 'review-minimum', '6')
    expect(build()).toMatchObject({ minimum: 10, from: 'repository' })
    expect(plan()?.minimum).toBe(9)
  },
)

it('names the flow in both views without writing implied choices', async () => {
  const who = person()
  const root = tempRepo()
  await who.wl(root, 'config', 'set', 'flow', 'full', '--user')
  const show = (...flags: string[]) => who.wl(root, 'config', 'show', ...flags)
  expect(await show()).toMatch(/plan-minimum +8 +\(flow\)/)
  expect(JSON.parse(await show('--json')).settings).toContainEqual({
    key: 'qa',
    value: 'on',
    source: 'flow',
  })
  await who.wl(root, 'config', 'set', 'flow', 'light', '--shared')
  expect(JSON.parse(await show('--json')).settings).toContainEqual({
    key: 'qa',
    value: 'off',
    source: 'default',
  })
})
