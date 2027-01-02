// A build whose review finds what its spec does not let it correct (#569).
import { expect } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import type { RunEvent } from '../../src/state/events.js'
import { told } from '../review/angles-fixture.js'
import { isolatePath } from './fixture.js'
import { watchFixture } from './watch-fixture.js'

export const FOUND = {
  level: 'serious',
  file: 'titles.js',
  line: 1,
  note: 'A tab is not a space here.',
}
export const WHY = 'The spec has to say whether a tab counts.'
export const [task] = QUEUE
export const id = String(task?.number)
export const YES = ['confirmed', 'It happens.']
export const NO = ['refuted', 'It is gone.']
export const SPEC = { spec: { 1: WHY } }

export async function prepared(
  turns: object[],
  verdictRounds: string[][],
  { settles = true, settings = {} }: { settles?: boolean; settings?: Record<string, string> } = {},
) {
  const f = watchFixture()
  isolatePath(f)
  await configureFactory(f, [task])
  await f.notifier()
  for (const [key, value] of Object.entries({
    ...{ 'run-review': 'off', 'review-model': 'fixture/reader', 'review-minimum': '10' },
    ...{ 'review-angles': 'correctness', ...settings },
  }))
    await f.scripted('config', 'set', key, value, '--user')
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--points',
      'spec',
      '--until',
      'draft',
      '--hours',
      '1,2',
    ],
    ...['--runs', '4', '--attempts', '5', ...(settles ? ['--questions', 'model'] : [])],
  )
  Object.assign(
    f.env,
    told({
      correctness: { rounds: [[FOUND], []] },
      'correctness/refute': { verdictRounds },
    }),
    { WHOLELOOP_TEST_HELD: JSON.stringify(turns) },
  )
  return f
}

export async function sentBack(...given: Parameters<typeof prepared>) {
  return finished(await prepared(...given))
}

export async function finished(f: Awaited<ReturnType<typeof prepared>>) {
  const result = await f.watch([f.stop])
  expect(result.code, result.text).toBe(0)
  const run = f.runFor(id)
  const types = (...wanted: RunEvent['type'][]) =>
    f.events(run.slug).flatMap(({ type }) => (wanted.includes(type) ? [type] : []))
  return { f, run, types, stop: run.headless?.stop }
}
