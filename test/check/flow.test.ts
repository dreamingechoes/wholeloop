// A preset must leave room for every explicit choice, including a refusal.
import { expect, it } from 'vitest'
import { settingIn, settingValues } from '../../src/check/settings.js'
import { gateReport } from '../../src/review/gate-lines.js'
import { buildGate, researchWays, specGate } from '../../src/run/clients.js'
import { person } from '../helpers/own-folder.js'
import { tempRepo } from '../helpers/temp.js'

it('supplies only missing defaults and identifies their source', () => {
  const full = settingValues({ flow: 'full' })
  expect(
    Object.fromEntries(full.filter((item) => item.flow).map((item) => [item.key, item.value])),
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
    expect(plan()).toMatchObject({ minimum: 8, from: 'user', flow: true })
    expect(build()).toMatchObject({ minimum: 8, from: 'user', flow: true, qa: { mode: 'whole' } })
    for (const gate of [plan(), build()]) {
      if (!gate) throw new Error('Missing minimum')
      expect(
        gateReport(
          'example',
          {
            minimum: gate.minimum,
            from: gate.from,
            angles: gate.angles,
            rounds: gate.rounds,
            flow: gate.flow,
            used: 0,
            reviews: [],
          },
          'review',
        )[0],
      ).toContain('set by flow')
    }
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
    source: 'default',
    flow: true,
  })
  await who.wl(root, 'config', 'set', 'flow', 'light', '--shared')
  expect(JSON.parse(await show('--json')).settings).toContainEqual({
    key: 'qa',
    value: 'off',
    source: 'default',
  })
})

it('describes the five phases without starting a client', async () => {
  const who = person()
  const root = tempRepo()
  const show = (...args: string[]) => who.wl(root, 'flow', ...args)
  const before = JSON.parse(await show('--json'))
  expect(before.flow).toBe('light')
  expect(before.phases.map((phase: { name: string }) => phase.name)).toEqual([
    'Research',
    'Plan',
    'Build',
    'QA',
    'Review',
  ])
  expect(before.phases.map((phase: { parallel: number }) => phase.parallel)).toEqual([
    1, 1, 1, 0, 0,
  ])
  expect(await show()).toContain('Research: in the session')
  await who.wl(root, 'config', 'set', 'flow', 'full')
  await who.wl(root, 'config', 'set', 'review-parallel', '2')
  await who.wl(root, 'config', 'set', 'plan-minimum', '9', '--user')
  const after = JSON.parse(await show('--json'))
  expect(after.phases[1]).toMatchObject({ setting: 'plan-minimum', readers: expect.any(Array) })
  expect(after.phases[1].back).toContain('9')
  expect(after.phases[3].readers).toHaveLength(3)
  expect(after.phases[4]).toMatchObject({ parallel: 2, source: 'flow' })
  expect(after.phases[4].readers).toHaveLength(4)
  const lines = await show()
  for (const phase of after.phases) {
    expect(lines).toContain(phase.name)
    expect(lines).toContain(phase.setting)
    expect(lines).toContain(phase.back)
    for (const reader of phase.readers) expect(lines).toContain(reader)
  }
})
