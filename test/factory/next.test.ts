// What wl factory next says is what the next pass does, and saying it changes nothing (#545).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { listRuns } from '../../src/state/runs.js'
import { contents } from '../helpers/own-folder.js'
import { watchFixture } from './watch-fixture.js'

const [task] = QUEUE
const item = (number: number, turn: object = {}) => ({
  ...{ ...task, number, title: `Collapse spaces ${number}` },
  url: `https://github.com/example/fixture/issues/${number}`,
  ...turn,
})
const BOARD = [
  item(41),
  item(42, { createdAt: '2027-01-04', priority: 'normal' }),
  item(43, { priority: 'high', body: `${task.body}`.replace('Type: fix', 'Type: feat') }),
  item(44, { priority: 'urgent', blockedBy: [42] }),
  item(45, { priority: 'high' }),
]

it.concurrent('takes the queue in the order that it gave before, and tells each reason once', async () => {
  const f = watchFixture()
  const queue = await configureFactory(f, BOARD)
  const empty = await f.command(['factory', 'next'])
  expect(empty.output.split('\n')).toEqual([
    '1. 41  Collapse spaces 41: place 1 in the queue',
    '2. 42  Collapse spaces 42: place 2 in the queue',
    '3. 43  Collapse spaces 43: place 3 in the queue',
    '4. 45  Collapse spaces 45: place 5 in the queue',
    'Not now:',
    '  44  Collapse spaces 44: waits for 42',
    'Without an active policy no pass takes anything, and the kinds of work are not judged.',
  ])
  await f.scripted('config', 'set', 'queue-order', 'priority,oldest')
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--points',
      'spec',
      '--until',
      'planned',
      '--hours',
      '0.5,1',
    ],
    ...['--runs', '5'],
  )
  const before = contents(f.store)
  const next = JSON.parse(await f.scripted('factory', 'next', '--json'))
  expect(contents(f.store)).toEqual(before)
  expect(next).toMatchObject({
    order: ['priority', 'oldest'],
    next: [
      { id: '45', why: 'priority high' },
      { id: '42', why: 'priority normal, waiting since 2027-01-04' },
      { id: '41', why: 'no priority or oldest, so after those that have it' },
    ],
    left: [
      { id: '44', reason: 'waits for 42' },
      { id: '43', reason: 'of kind feat, and the policy covers fix' },
    ],
    notes: [],
  })
  const { report } = await f.watch([
    () => {},
    () => writeFileSync(queue, JSON.stringify([...BOARD.slice(0, 3), item(44), BOARD[4]])),
    f.stop,
  ])
  const taken = listRuns(f.store, { repo: f.project })
    .filter(({ tracker }) => tracker)
    .map(({ id, tracker, chosen }) => ({ id: tracker?.id, chosen, at: id }))
    .sort((a, b) => started(f, a.at).localeCompare(started(f, b.at)))
  expect(taken.map(({ id }) => id)).toEqual(['45', '42', '41', '44'])
  expect(taken.slice(0, 3).map(({ chosen }) => chosen)).toEqual(
    next.next.map(({ why }: { why: string }) => why),
  )
  expect(report.factory.watch.left).toEqual([expect.objectContaining({ id: '43' })])
  const folder = join(f.store, 'watch-logs')
  const passes = readFileSync(join(folder, readdirSync(folder)[0] ?? ''), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter(({ type }) => type === 'factory.passed')
  expect(passes.map(({ left = [] }) => left.map(({ id }: { id: string }) => id))).toEqual([
    ['44', '43'],
    [],
    [],
  ])
  const { slug } = f.runFor('45')
  expect(await f.scripted('log', slug)).toContain('Why now: priority high')
  expect(await f.scripted('status', slug)).toContain(
    'Item 45 went before the rest for this: priority high.',
  )
  const told = await f.scripted('factory', 'report')
  expect(told).toContain('  Why now: priority high')
  expect(told).toContain('  43  Collapse spaces 43: of kind feat, and the policy covers fix')
  expect(await f.scripted('status')).toContain(
    '1 queued item stays for now. See why with wl factory next.',
  )
})

const started = (f: ReturnType<typeof watchFixture>, id: string) =>
  JSON.parse(readFileSync(join(f.store, 'runs', id, 'events.jsonl'), 'utf8').split('\n')[0] ?? '{}')
    .at

it.concurrent('takes each item once in a single pass, and keeps what stays in its report', async () => {
  const f = watchFixture()
  await configureFactory(f, [item(41), item(44, { blockedBy: [99] }), item(45)])
  await f.scripted(
    ...['policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned'],
  )
  const { output } = await f.command(['factory', '--client', 'opencode', '--json'])
  const { items, factory } = JSON.parse(output)
  expect(items.map(({ id }: { id: string }) => id).sort()).toEqual(['41', '45'])
  expect(factory.message).toBe('Nothing else in the queue can start now.')
  expect(factory.left).toEqual([
    { id: '44', title: 'Collapse spaces 44', reason: 'waits for 99 (not in the queue)' },
  ])
})

it('asks for a queue when none is bound', async () => {
  const f = watchFixture()
  const { code, output } = await f.command(['factory', 'next', '--json'])
  expect(code).toBe(3)
  expect(output).toContain('No task queue is bound here.')
})
