// A turn that passes its part of the tokens is ended, is charged and goes on later (#791).
import { expect, it } from 'vitest'
import type { AdapterContext, SessionEntry } from '../../src/install/adapter.js'
import { partUsed } from '../../src/run/part.js'
import { isolatedClientEnv } from '../helpers/io.js'
import { fixture, idea } from './headless-fixture.js'

it('ends a turn when it passes its part, and the work goes on with more tokens', async () => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--tokens', '3,3'])
  // Its first answer has 4 tokens. Then it would work for a minute more.
  const began = Date.now()
  const { result } = await f.invoke(idea, { WHOLELOOP_TEST_RUN_HANG: 'plan' })
  expect(Date.now() - began).toBeLessThan(50_000)
  expect(result.turns).toMatchObject([{ step: 'plan', tokens: 4 }])
  expect(result.turns[0]).not.toHaveProperty('allowance')
  expect(result.stop).toMatchObject({ reason: 'limit' })
  // Starting again does not pass the limit of the day.
  const again = await f.invoke(['run', result.slug])
  expect(again.result.stop ?? again.result).toMatchObject({ reason: 'limit' })
  expect(again.result.turns).toHaveLength(1)
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--tokens', '40,40'])
  const later = await f.invoke(['run', result.slug])
  expect(later.result.turns).toHaveLength(2)
  expect(later.result.stop).toMatchObject({ reason: 'person', step: 'plan' })
})

const answer = (at: number, output: number, message: string): SessionEntry => ({
  at: new Date(at).toISOString(),
  role: 'agent',
  message,
  usage: { output, input: 0, cacheRead: 0, cacheWrite: 0 },
})

it('counts only what this turn answered, and each answer once', () => {
  const env = isolatedClientEnv()
  const context: AdapterContext = { home: env.HOME ?? '', env, root: null }
  const from = Date.now()
  const before = answer(from - 1000, 500, 'earlier')
  const used = (entries: SessionEntry[], tokens: number | undefined) =>
    partUsed({ readSession: () => entries }, context, { from, tokens })('one')
  const twice = [answer(from, 60, 'a'), answer(from, 60, 'a')]
  expect(used([before, ...twice], 100)).toBe(false)
  expect(used([before, ...twice, answer(from + 1, 40, 'b')], 100)).toBe(false)
  expect(used([before, ...twice, answer(from + 1, 41, 'b')], 100)).toBe(true)
  expect(used([before, ...twice], undefined)).toBe(false)
  // A client without records says what it used at its end, or never.
  expect(partUsed({}, context, { from, tokens: 1 })('one')).toBe(false)
  expect(partUsed({ readSession: () => null }, context, { from, tokens: 1 })('one')).toBe(false)
})
