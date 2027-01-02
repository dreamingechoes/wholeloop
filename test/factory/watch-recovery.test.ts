// What a new watch does with the runs that a dead one left, before it takes anything new.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { configureFactory, OPEN_QUESTION, QUEUE } from '../../measure/smoke/factory.js'
import { withLocationEnv } from '../../src/state/location.js'
import { appendEvent } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { endedProcess } from '../helpers/crash.js'
import { watchFixture } from './watch-fixture.js'

const [firstTask, secondTask] = QUEUE
const grant = [
  'policy',
  'grant',
  '--without-walls',
  '--points',
  'spec',
  '--until',
  'planned',
  '--hours',
  '0.5,1',
]
type NewEvent = Parameters<typeof appendEvent>[3]

let gone: number
beforeAll(async () => {
  gone = await endedProcess()
})

/** A turn whose controller and client both ended without recording it. */
const crashedTurn = (): NewEvent[] => [
  { type: 'headless.started', client: 'opencode', model: null },
  { type: 'headless.turn-started', step: 'plan', reserved: { tokens: 700, seconds: 60 } },
  { type: 'headless.client', pid: gone },
]

it.concurrent('uses the answer the dead watch was using, and asks nothing twice', async () => {
  const f = watchFixture()
  await configureFactory(f, [OPEN_QUESTION])
  await f.notifier()
  await f.scripted(...grant)
  await f.watch([f.stop])
  const { slug, id } = f.runFor('32')
  expect(f.sent()).toHaveLength(1)
  await f.scripted('answer', slug, 'Use an ellipsis.')
  const answered = f.events(slug).at(-1)
  if (answered?.type !== 'factory.answered') throw new Error('The answer was not recorded.')
  for (const event of [
    { type: 'factory.resumed', answer: answered.id } satisfies NewEvent,
    ...crashedTurn(),
  ])
    appendEvent(f.store, id, f.project, event)

  const result = await f.watch([f.stop])
  expect(result.report.items, result.text).toEqual([
    expect.objectContaining({ id: '32', endpoint: 'planned' }),
  ])
  const spec = readFileSync(
    withLocationEnv(f.env, () => specPath(f.project, slug)),
    'utf8',
  )
  expect(spec.match(/Use an ellipsis\./g)).toHaveLength(1)
  expect(f.events(slug).filter(({ type }) => type === 'headless.replied')).toHaveLength(1)
  expect(f.sent()).toHaveLength(1)
})

it.concurrent('counts the lost turn, parks a second interruption and tells the person once', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.notifier()
  await f.scripted(...grant)
  const slug = 'trim-titles'
  const id = f.parked(firstTask, slug)
  for (const event of [
    ...crashedTurn(),
    {
      type: 'headless.interrupted',
      interruption: { step: 'plan', at: new Date().toISOString() },
      found: [],
      done: [],
    } satisfies NewEvent,
    ...crashedTurn(),
  ])
    appendEvent(f.store, id, f.project, event)
  const result = await f.watch([() => {}, f.stop])
  expect(result.report.escalations).toEqual([
    expect.objectContaining({
      slug,
      kind: 'refusal',
      message: expect.stringContaining('The plan step was interrupted twice without progress'),
    }),
  ])
  expect(f.sent()).toHaveLength(1)
  // Nothing measured the turn, so the run and the day both count what it was allowed to use.
  expect(result.report.items).toEqual([
    expect.objectContaining({ id: '31', cost: expect.objectContaining({ tokens: 704 }) }),
  ])
  expect(await f.scripted('policy', 'show')).toContain('704')
  expect(() => readFileSync(f.log, 'utf8')).toThrow()
})

it.concurrent('carries on an item that the dead watch had claimed and never begun', async () => {
  const f = watchFixture()
  await configureFactory(f, [secondTask])
  await f.scripted(...grant)
  await f.watch([f.stop])
  const { slug, id } = f.runFor('32')
  // Only the claim is left: the first turn had not started.
  const claimed = f.events(slug).slice(0, 2)
  expect(claimed.map(({ type }) => type)).toEqual(['plan.started', 'factory.worktree'])
  const log = join(f.store, 'runs', id, 'events.jsonl')
  writeFileSync(log, claimed.map((event) => `${JSON.stringify(event)}\n`).join(''))
  const result = await f.watch([f.stop])
  expect(result.report.items, result.text).toEqual([
    expect.objectContaining({ id: '32', endpoint: 'planned' }),
  ])
  expect(f.runFor('32').id).toBe(id)
})
