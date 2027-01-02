// Something damaged holds back only itself and what depends on it, and nothing acts on what cannot be read (#794).
import { appendFileSync, chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { run as cli } from '../../src/cli/run.js'
import { parseQueue } from '../../src/factory/queue.js'
import { listRuns } from '../../src/state/runs.js'
import {
  appendEvent,
  eventsFile,
  type InvalidEvent,
  readRun,
  repositoryStatePath,
} from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'
import { watchFixture } from './watch-fixture.js'

const [task] = QUEUE
const item = (number: number, turn: object = {}) => ({
  ...{ ...task, number, title: `Collapse spaces ${number}` },
  url: `https://github.com/example/fixture/issues/${number}`,
  ...turn,
})
const text = (...items: unknown[]) => JSON.stringify(items)
const plain = (id: string, more: object = {}) => ({ id, title: `Task ${id}`, body: '', ...more })

it.each([
  ['it has no title', [{ id: 'b', body: '' }], 'b'],
  ['its body is not a text', [{ id: 'b', title: 'B', body: 4 }], 'b'],
  ['its url is not an HTTP link', [plain('b', { url: 'file:///b' })], 'b'],
  ['the queue has it twice, with different texts', [plain('b'), plain('b', { body: 'x' })], 'b'],
  [
    'it has no id, so nothing can wait for it by its name',
    [{ title: 'Without a name', body: '' }],
    'item 2',
  ],
  ['it has no id, so nothing can wait for it by its name', ['a text'], 'item 2'],
])('sets one task aside: %s', (unread, entries, id) => {
  const queue = parseQueue(text(plain('a'), ...entries, plain('c')))
  expect(queue.map((one) => one.id)).toEqual(['a', id, 'c'])
  expect(queue.map((one) => one.unread)).toEqual([undefined, unread, undefined])
})

it('sets both aside when two tasks have the same page', () => {
  const url = 'https://tasks.invalid/1'
  const queue = parseQueue(text(plain('a', { url }), plain('b', { url }), plain('c')))
  expect(queue.map(({ unread }) => Boolean(unread))).toEqual([true, true, false])
})

it('takes nothing of an answer that was cut in any place', () => {
  const list = text(plain('a'), plain('b', { url: 'https://tasks.invalid/b' }), plain('c'))
  for (let length = 1; length < list.length; length += 1)
    expect(() => parseQueue(list.slice(0, length)), `${length} letters`).toThrow()
  const lines = [plain('a'), plain('b'), { complete: true }].map((one) => JSON.stringify(one))
  expect(parseQueue(`${lines.join('\n')}\n`)).toHaveLength(2)
  const all = lines.join('\n')
  for (let length = 1; length < all.length; length += 1)
    expect(() => parseQueue(all.slice(0, length)), `${length} letters`).toThrow()
  // A whole line is missing, and the last one that came is complete.
  expect(() => parseQueue(`${lines.slice(0, 2).join('\n')}\n`)).toThrow('is complete')
  // Nothing at all is an empty queue, as many commands print it.
  expect(parseQueue('')).toEqual([])
})

const FACTORY = ['factory', '--client', 'opencode']
const GRANT = [
  'policy',
  'grant',
  '--without-walls',
  '--points',
  'spec',
  '--until',
  'planned',
  '--runs',
  '5',
]
async function granted(queue: readonly object[]) {
  const f = watchFixture()
  const file = await configureFactory(f, queue as typeof QUEUE)
  await f.notifier()
  await f.scripted(...GRANT, '--hours', '0.5,1')
  /** What the person was told, each time. */
  const messages = () => f.sent().map((one) => one.WHOLELOOP_NOTIFY_TEXT ?? '')
  const taken = () =>
    listRuns(f.store, { repo: f.project })
      .flatMap(({ tracker }) => tracker?.id ?? [])
      .sort()
  const pass = async () => JSON.parse((await f.command([...FACTORY, '--json'])).output)
  const next = async () => JSON.parse(await f.scripted('factory', 'next', '--json'))
  return { ...f, file, taken, messages, pass, next }
}

it('goes on with the others, never starts what depends on it, and takes it once it can be read', async () => {
  const damaged = item(42, { title: '' })
  const f = await granted([
    item(41),
    damaged,
    item(43, { blockedBy: [42] }),
    item(44, { blockedBy: [43] }),
    item(45),
    item(46, { blockedBy: [47, 42] }),
    item(47, { blockedBy: [46] }),
  ])
  const { next, left } = await f.next()
  expect(next.map(({ id }: { id: string }) => id)).toEqual(['41', '45'])
  const why = Object.fromEntries(left.map(({ id, reason }: Record<string, string>) => [id, reason]))
  expect(why['42']).toBe('it cannot be read: it has no title')
  expect(Object.keys(why).sort()).toEqual(['42', '43', '44', '46', '47'])
  await f.pass()
  expect(f.taken()).toEqual(['41', '45'])
  await f.pass()
  // Once for each thing, and not at each look.
  expect(f.messages().filter((one) => one.includes('it has no title'))).toHaveLength(1)
  writeFileSync(f.file, JSON.stringify([item(42)]))
  await f.pass()
  expect(f.taken()).toEqual(['41', '42', '45'])
})

it('does nothing with a run whose record is damaged, and goes on with the others', async () => {
  const f = await granted([item(41)])
  await f.pass()
  const [run] = listRuns(f.store, { repo: f.project })
  if (!run) throw new Error('Nothing was taken.')
  const file = eventsFile(f.store, run.id)
  const before = readFileSync(file, 'utf8')
  appendFileSync(file, '{"type":"something broken"\n')
  const broken = readFileSync(file, 'utf8')
  writeFileSync(f.file, JSON.stringify([item(41), item(42)]))
  await f.pass()
  expect(f.taken()).toEqual(['41', '42'])
  for (const args of [
    ['run', run.slug, '--client', 'opencode'],
    ['plan', 'approve', run.slug],
    ['build', 'start', run.slug],
  ])
    expect((await f.command(args)).code, args.join(' ')).not.toBe(0)
  expect(readFileSync(file, 'utf8')).toBe(broken)
  const io = memoryIo(f.project, f.env)
  await cli(['status'], io)
  expect(io.stderr.join('\n')).toContain(run.id)
  // Without the line it is a run as any other.
  writeFileSync(file, before)
  expect((await f.command(['status', run.slug])).code).toBe(0)
})

it.each([
  ['damaged', (file: string) => writeFileSync(file, '{"schema": "wholeloop/pol')],
  ['without what a policy has', (file: string) => writeFileSync(file, '{}')],
  ['that cannot be opened', (file: string) => chmodSync(file, 0)],
])('takes nothing with a policy %s, and says it once', async (_, damage) => {
  const f = await granted([item(41)])
  const file = repositoryStatePath(f.store, 'policy', f.project)
  damage(file)
  try {
    await f.pass()
    await f.pass()
    expect(f.taken()).toEqual([])
    expect(f.messages().filter((one) => one.includes('The policy cannot be read'))).toHaveLength(1)
  } finally {
    chmodSync(file, 0o600)
  }
})

it('takes nothing with a policy of a later version', async () => {
  const f = await granted([item(41)])
  const file = repositoryStatePath(f.store, 'policy', f.project)
  writeFileSync(file, readFileSync(file, 'utf8').replace(/policy@\d+/, 'policy@99'))
  writeFileSync(join(f.store, 'version.json'), '{"wl":"9.0.0"}')
  await f.pass()
  expect(f.taken()).toEqual([])
})

it('goes on with a run whose last line was cut by a crash, which is not a damaged one', () => {
  const store = tempDir()
  const add = (event: Parameters<typeof appendEvent>[3]) =>
    appendEvent(store, 'trim-1', '/titles', event)
  const start = { type: 'plan.started', slug: 'trim', workType: 'fix', idea: 'Trim' } as const
  add(start)
  const file = eventsFile(store, 'trim-1')
  const whole = readFileSync(file, 'utf8').trimEnd()
  const commented = { type: 'factory.commented', state: 'attempted' } as const
  const read = () => {
    const invalid: InvalidEvent[] = []
    return [readRun(store, 'trim-1', invalid).length, invalid.filter(({ cut }) => !cut).length]
  }
  for (const [left, events] of [
    [whole.slice(0, 40), 2],
    // Only its end of line was missing, so what it says counts.
    [whole, 4],
  ] as const) {
    appendFileSync(file, left)
    add(commented)
    expect(read()).toEqual([events, 0])
  }
  appendFileSync(file, `${whole.slice(0, 40)}\n`)
  expect(read()).toEqual([4, 1])
})
