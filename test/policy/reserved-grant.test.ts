// What the person reads before a policy asks for reserved checks, and when it is refused (#684).
import { expect, it } from 'vitest'
import { reservingOutlook } from '../../src/cost/reserving.js'
import type { RunState } from '../../src/state/run-state.js'
import { fixture } from '../run/headless-fixture.js'
import type { Fixture } from '../run/recovery-fixture.js'

const POINTS = ['--until', 'ready', '--points', 'result,ready']
const ask = (f: Fixture, ...more: string[]) =>
  f.invoke(['policy', 'grant', '--without-walls', ...POINTS, ...more])
const set = (f: Fixture, key: string, value: string) =>
  f.invoke(['config', 'set', key, value, '--user'])

it.each([
  ['the same model', 'reserve-model', 'fixture/local'],
  ['the same model with another provider', 'reserve-model', 'other/LOCAL'],
  ['the model of another difficulty', 'build-hard-model', 'fixture/other'],
])('is refused with %s', async (_, key, model) => {
  const f = await fixture()
  await set(f, 'reserve-model', 'fixture/other')
  await set(f, key, model)
  const { code, result } = await ask(f, '--reserved')
  expect(code).toBe(3)
  expect(JSON.stringify(result)).toContain('need another model than the build')
  expect(JSON.stringify(result)).toContain('wl config set reserve-model <model> --user')
  // Without the option they are not required, so one model can do both.
  expect((await ask(f)).code).toBe(0)
  expect(await f.text(['policy', 'show'])).toContain('It can also be the one that builds')
})

it('is refused when wl cannot tell them apart, with the name that is missing', async () => {
  const f = await fixture()
  const { result } = await ask(f, '--reserved')
  expect(result.message).toContain('fixture/local would do both')
  await set(f, 'reserve-model', 'fixture/other')
  await set(f, 'build-hard-client', 'claude')
  await set(f, 'reserve-client', 'claude')
  const { result: unnamed } = await ask(f, '--reserved')
  expect(unnamed.message).toContain('the default of its client')
  expect(unnamed.next).toContain('wl config set build-model <model> --user')
})

it('is not refused for a difficulty that gets none', async () => {
  const f = await fixture()
  await set(f, 'reserve-model', 'fixture/other')
  await set(f, 'build-easy-model', 'fixture/other')
  await set(f, 'reserved-for', 'normal,hard')
  const { code, result } = await ask(f, '--reserved')
  expect(code, JSON.stringify(result)).toBe(0)
  expect(result.policy.reserved).toEqual({ for: ['normal', 'hard'] })
  // What the person saw stays, whatever a setting says later.
  await set(f, 'reserved-for', 'hard')
  expect(await f.text(['policy', 'show'])).toContain('Each normal or hard change needs reserved')
})

it('needs a point that accepts a build', async () => {
  const f = await fixture()
  await set(f, 'reserve-model', 'fixture/other')
  const { code } = await f.invoke([
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--reserved',
  ])
  expect(code).toBe(2)
})

it('shows both turns before anything is granted, and says nothing without them', async () => {
  const f = await fixture()
  const preview = (...more: string[]) =>
    f.text(['policy', 'grant', '--without-walls', ...POINTS, ...more, '--preview'])
  expect(await preview()).not.toContain('reserved')
  await set(f, 'reserve-model', 'fixture/other')
  await set(f, 'review-refute-model', 'fixture/second')
  await set(f, 'reserved-limit', '2')
  const text = await preview('--reserved')
  expect(text).toContain(
    'Each change needs reserved checks: up to 2, written by opencode fixture/other, which does not build it.',
  )
  expect(text).toContain('A second reader, opencode fixture/second, takes away')
  expect(text).toContain('They are two more turns. Usually: not enough to compare yet (no changes')
  expect(text).toContain('Without --without-walls it cannot.')
  const { result } = await ask(f, '--reserved', '--preview')
  expect(result.reserving).toMatchObject({
    ...{ required: true, limit: 2, for: ['easy', 'normal', 'hard'] },
    ...{ writer: { model: 'fixture/other' }, reader: { model: 'fixture/second' } },
  })
})

it('says what the turns cost once there are enough of them', () => {
  const writer = { client: 'one', model: 'a', clientFrom: '', modelFrom: null }
  const reader = { client: 'one', model: 'b', clientFrom: '', modelFrom: null }
  const turn = (reserves: 'rules' | 'second look', tokens: number) => ({
    ...{ step: 'build', reserves, tokens, seconds: 60, client: 'one', recorded: [], at: '' },
    model: reserves === 'rules' ? 'a' : 'b',
  })
  const change = (tokens: number) =>
    ({
      repo: '/one',
      reservedWritten: { at: '2026-01-01', count: 1, left: 0, writer },
      headless: { turns: [turn('rules', tokens), turn('second look', 100)] },
    }) as unknown as RunState
  const four = [900, 900, 900, 900].map(change)
  expect(reservingOutlook(four, { writer, reader }, '/one')).toContain('4 changes with these')
  expect(reservingOutlook([...four, change(900)], { writer, reader }, '/one')).toMatch(
    /^Usually: about 2 minutes and about 1k .*\(5 changes with these models\)$/,
  )
})
