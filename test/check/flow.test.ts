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
  const light = await show()
  expect(light).toMatch(/Research +in the session +1/)
  expect(light).toMatch(/QA +off +wl config set qa on/)
  expect(light).toMatch(/Review +off +wl config set run-review on/)
  expect(light).not.toContain('Up to 0')
  expect(
    light
      .trim()
      .split('\n')
      .every((line) => line.length <= 100),
  ).toBe(true)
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
  const rows = lines.split('\n').filter((line) => /^(Research|Plan|Build|QA|Review) +/.test(line))
  expect(rows).toHaveLength(5)
  for (const [i, phase] of after.phases.entries()) {
    expect(rows[i]).toContain(phase.name)
    expect(rows[i]).toContain(phase.setting)
    expect(rows[i]).toContain(String(phase.parallel))
    expect(rows[i]).toContain(String(phase.value))
    expect(phase.back.length).toBeGreaterThan(0)
  }
  expect(rows[1]).toContain('per-user config.json')
  expect(rows[4]).toContain('(flow)')
  expect(
    lines
      .trim()
      .split('\n')
      .every((line) => line.length <= 100),
  ).toBe(true)
  expect(lines.split(after.phases[2].readers[0])).toHaveLength(2)
  expect(after.phases[4].readers[0]).toContain(after.phases[2].readers[0])
})

it('identifies files and singles out the reader with another model', async () => {
  const who = person()
  const root = tempRepo()
  const set = (key: string, value: string, ...flags: string[]) =>
    who.wl(root, 'config', 'set', key, value, ...flags)
  await set('research-angles', 'on')
  await set('flow', 'full', '--shared')
  await set('qa', 'off', '--user')
  await set('review.security.model', 'fixture/security', '--user')
  const rows = await who.wl(root, 'flow')
  expect(rows).toContain('.wholeloop/config.json')
  expect(rows).toMatch(/Research .*\(project\)/)
  expect(rows).toContain('project = your settings for this repository')
  expect(rows).toMatch(/QA +off .*per-user config.json/)
  const base = rows.split('Client: ')[1]?.split(' ')[0]
  if (!base) throw new Error('Missing client')
  expect(rows.split(base)).toHaveLength(2)
  expect(rows.match(/fixture\/security/g)).toHaveLength(1)
  expect(rows).toMatch(/Review.*security.*fixture\/security/)
  expect(
    rows
      .trim()
      .split('\n')
      .every((line) => line.length <= 100),
  ).toBe(true)
  const json = JSON.parse(await who.wl(root, 'flow', '--json'))
  expect(json.phases[0].sourceFile).toBe('your settings for this repository')
  expect(json.phases[3].sourceFile).toBe('per-user config.json')
  expect(json.phases[4].readers.join(' ')).toContain('fixture/security')
})
