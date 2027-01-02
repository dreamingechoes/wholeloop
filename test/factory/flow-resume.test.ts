// The queue and the terminal can own successive turns of the same change.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { APPROVE } from '../run/recovery-fixture.js'
import { watchFixture } from './watch-fixture.js'

it('resumes factory work in a session under its first flow and a later explicit choice', async () => {
  const f = watchFixture()
  const [item] = QUEUE
  await configureFactory(f, [item], 'spec')
  await f.scripted('config', 'set', 'flow', 'full', '--user')
  await f.scripted('config', 'set', 'plan-minimum', 'none', '--user')
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'built',
    '--points',
    'spec',
    '--attempts',
    '3',
  )
  f.env.WHOLELOOP_TEST_RUN_MODE = 'force-policy'
  const intake = await f.command(['factory', '--client', 'opencode', '--json'])
  const slug = JSON.parse(intake.output).items[0].slug
  expect(f.events(slug)[0]).toMatchObject({ type: 'plan.started', flow: 'full' })
  expect(f.runFor(String(item.number)).headless?.stop?.reason).toBe('person')
  delete f.env.WHOLELOOP_TEST_RUN_MODE
  await f.scripted('config', 'set', 'flow', 'light', '--user')
  await f.scripted('config', 'set', 'qa', 'off', '--user')
  const resumed = await f.scripted('run', slug, '--reply', APPROVE, '--json')
  expect(resumed).toContain(slug)
  const change = f.runFor(String(item.number))
  expect(change.gate?.minimum).toBe(8)
  expect(change.gate?.qa).toBeUndefined()
  expect(change.commit).toBeTruthy()
})

it('refuses a factory override before intake', async () => {
  const f = watchFixture()
  const [item] = QUEUE
  await configureFactory(f, [item])
  await f.scripted('policy', 'grant', '--without-walls', '--until', 'planned')
  const result = await f.command(['factory', '--flow', 'full', '--json'])
  expect(result.code).toBe(2)
  expect(result.output).toContain('--flow')
  expect(() => f.runFor(String(item.number))).toThrow()
})
