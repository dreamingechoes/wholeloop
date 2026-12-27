// What the task of a run says now, whatever tracker keeps it, and what the work does with that (#665).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run as cli } from '../../src/cli/run.js'
import { acceptText } from '../../src/factory/authors.js'
import { taskBindings } from '../../src/factory/queue.js'
import {
  compareTask,
  itemBinding,
  itemProblem,
  parseItem,
  taskNow,
  taskStop,
} from '../../src/factory/task-now.js'
import type { Policy } from '../../src/policy/policy.js'
import type { RunState } from '../../src/state/run-state.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const CRITERIA = '## Acceptance criteria\n- [ ] Titles are trimmed\n'
const MEASURED = `${CRITERIA}
## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signup-rate | adoption | not measured yet | at least 3% | metric.signup-rate | one week | close Friday |
`
const task = (given: object = {}) => ({
  ...{ id: 'T-1', title: 'Trim titles', body: CRITERIA, url: 'https://tracker.example/T-1' },
  ...given,
})
const open = (given: object = {}) => ({ item: task(given), state: 'open' as const })

it.each([
  ['the same', task(), open(), []],
  ['a ticked box', task(), open({ body: CRITERIA.replace('[ ]', '[x]') }), []],
  ['closed', task(), { ...open(), state: 'closed' as const }, ['It was closed.']],
  [
    'somebody new',
    task({ assignees: ['ada'] }),
    open({ assignees: ['ada', 'grace'] }),
    ['It was assigned to grace.'],
  ],
  [
    'the same number in another project',
    task({ id: '31', url: 'https://tracker.example/one/issues/31' }),
    open({ id: '31', url: 'https://tracker.example/two/issues/31' }),
    [
      'The tracker answers with https://tracker.example/two/issues/31, and the task was taken from https://tracker.example/one/issues/31.',
    ],
  ],
  [
    'the same number in another project, with the number in the query',
    task({ id: '31', url: 'https://tracker.example/one?task=31' }),
    open({ id: '31', url: 'https://tracker.example/two?task=31' }),
    [expect.stringContaining('/two?task=31')],
  ],
  [
    'a link with another title in it',
    task({ url: 'https://tracker.example/team/issue/T-1/trim-titles' }),
    open({ url: 'https://tracker.example/team/issue/T-1/trim-every-title' }),
    [],
  ],
  ['a link with other capitals', task(), open({ url: 'https://Tracker.example/t-1/' }), []],
  ...(
    [
      // Where the project of the task can be, besides the path before its number.
      ['a parameter', '/a/T-1?project=one', '/a/T-1?project=two', true],
      ['a parameter beside the number', '/task?id=T-1&p=one', '/task?id=T-1&p=two', true],
      ['the part after the #', '/#/one/T-1', '/#/two/T-1', true],
      ['the capitals of its name', '/One/T-1', '/one/T-1', true],
      ['the same parameters in another order', '/task?id=T-1&p=one', '/task?p=one&id=T-1', false],
      ['another title after the #', '/#/one/T-1/trim', '/#/one/T-1/cut', false],
      ['another part of the page', '/one/T-1#details', '/one/T-1#comments', false],
      ['a number written in another way', '/one/T-1', '/one/T%2D1', false],
    ] as const
  ).map(
    ([name, one, other, stops]) =>
      [
        `a link with ${name}`,
        task({ url: `https://tracker.example${one}` }),
        open({ url: `https://tracker.example${other}` }),
        stops ? [expect.stringContaining(`answers with https://tracker.example${other}, and`)] : [],
      ] as [string, ReturnType<typeof task>, ReturnType<typeof open>, string[]],
  ),
  ['no link now', task(), open({ url: '' }), []],
  ['nobody now', task({ assignees: ['ada'] }), open({ assignees: [] }), []],
  // A queue that never said who has a task cannot tell a new person from an old one.
  ['people that nobody said before', task(), open({ assignees: ['ada'] }), []],
  [
    'another criterion',
    task(),
    open({ body: CRITERIA.replace('trimmed', 'cut at 80') }),
    [
      'It asks for something new: “Titles are cut at 80”.',
      'It no longer asks for “Titles are trimmed”.',
    ],
  ],
  [
    'another target',
    task({ body: MEASURED }),
    open({ body: MEASURED.replace('3%', '5%').replace('not measured yet', '2%') }),
    [
      'It asks for something new: “signup-rate, adoption, at least 5%, one week, metric.signup-rate, close Friday”.',
      'It no longer asks for “signup-rate, adoption, at least 3%, one week, metric.signup-rate, close Friday”.',
    ],
  ],
])('finds %s', (_name, before, now, stops) => {
  expect(compareTask(before, now, false).stops).toEqual(stops)
})

it('notes another change of the text, and leaves out who has it when that does not count', () => {
  const note = 'The text of its task changed after it was taken.'
  expect(compareTask(task(), open({ body: `Why it matters.\n\n${CRITERIA}` }), false)).toEqual({
    ...{ stops: [], note },
  })
  expect(compareTask(task(), open({ title: 'Trim every title' }), false).note).toBe(note)
  expect(compareTask(task(), open({ body: `${CRITERIA}\n\n` }), false)).toEqual({ stops: [] })
  const people = open({ assignees: ['grace'] })
  expect(compareTask(task({ assignees: [] }), people, true)).toEqual({ stops: [] })
})

it('reads one task in any of the forms a command prints it, and nothing else', () => {
  const said = { id: 'T-1', title: 'Trim titles', body: '', state: 'OPEN' }
  const wanted = { id: 'T-1', url: '' }
  for (const text of [JSON.stringify(said), JSON.stringify([said]), JSON.stringify(said, null, 2)])
    expect(parseItem(text, wanted)).toMatchObject({ item: { id: 'T-1' }, state: 'open' })
  for (const other of [
    '',
    'Not found',
    '[]',
    JSON.stringify([said, said]),
    JSON.stringify({ ...said, id: 'T-2' }),
    JSON.stringify({ ...said, state: 'waiting' }),
    JSON.stringify({ ...said, state: undefined }),
    JSON.stringify({ ...said, title: undefined }),
  ])
    expect(parseItem(other, wanted), other).toBeNull()
})

/** A tracker that wl has never heard of: two files that a command prints. */
async function tracker(given: { item?: boolean } = { item: true }) {
  const [root, store] = [tempRepo({ 'README.md': '#\n' }), tempDir()]
  const env = { ...process.env, WHOLELOOP_HOME: store }
  const file = (name: string) => join(store, `${name}.json`)
  const write = (name: string, value: unknown) => writeFileSync(file(name), JSON.stringify(value))
  const bind = async (point: string, source: string) => {
    const io = memoryIo(root, env)
    expect(await cli(['config', 'bind', point, 'command', source], io), io.stderr.join()).toBe(0)
  }
  await bind('tasks.queue', `cat ${file('queue')}`)
  if (given.item)
    await bind(
      'tasks.item',
      `cat ${store}/$WHOLELOOP_TASK_ID.json && echo $WHOLELOOP_TASK_URL >> ${store}/asked`,
    )
  write('queue', [task()])
  const authors = memoryIo(root, env)
  expect(await cli(['config', 'set', 'queue-authors', 'anyone', '--user'], authors)).toBe(0)
  const place = { root, store, env }
  const grant = () =>
    ({
      ...{ queue: taskBindings(root, store).fingerprint, authors: ['anyone'] },
      task: itemBinding(root, store)?.fingerprint,
    }) as Policy
  const run = (extra: object = {}) =>
    ({ slug: 'trim-titles', tracker: task(), ...extra }) as RunState
  return { ...place, place, bind, write, grant, run }
}

it('asks the command of a tracker that it does not know, wherever the card is', async () => {
  const t = await tracker()
  // Another card is in the queue now. That says nothing of this one.
  t.write('queue', [])
  t.write('T-1', { ...task(), state: 'open' })
  expect(await taskNow(t.place, t.run(), t.grant())).toEqual({ is: 'same' })
  t.write('T-1', { ...task(), state: 'closed' })
  const found = await taskNow(t.place, t.run(), t.grant())
  expect(found).toMatchObject({
    is: 'changed',
    message: 'Its task T-1 changed after the factory took it. It was closed.',
  })
  // The person said to go on with this change, and not with the next one.
  const tasksAccepted = found.is === 'changed' ? [found.task] : []
  expect(await taskNow(t.place, t.run({ tasksAccepted }), t.grant())).toEqual({
    is: 'same',
    note: 'The person went on with the work as it is, although its task changed. It was closed.',
  })
  t.write('T-1', { ...task({ body: '' }), state: 'closed' })
  expect(await taskNow(t.place, t.run({ tasksAccepted }), t.grant())).toMatchObject({
    is: 'changed',
  })
  // The number says nothing of which project it is from, and the person can say that it is this one.
  t.write('T-1', { ...task({ url: 'https://tracker.example/renamed/T-1' }), state: 'open' })
  const renamed = await taskNow(t.place, t.run(), t.grant())
  expect(renamed).toMatchObject({
    is: 'changed',
    message: expect.stringContaining('/renamed/T-1, and the task was taken from'),
    next: expect.stringContaining('--reply "go on"'),
  })
  const renaming = { tasksAccepted: renamed.is === 'changed' ? [renamed.task] : [] }
  expect((await taskNow(t.place, t.run(renaming), t.grant())).is).toBe('same')
  t.write('T-1', 'Sign in first')
  expect((await taskNow(t.place, t.run(), t.grant())).is).toBe('unread')
  expect(readFileSync(join(t.store, 'asked'), 'utf8')).toContain(`${task().url}\n`)
  // Work that is not an item of the tracker has nothing to read.
  expect(await taskNow(t.place, t.run({ maintenance: {} }), t.grant())).toEqual({ is: 'same' })
})

it('reads only the queue with a policy that does not have the command', async () => {
  const t = await tracker()
  t.write('T-1', { ...task(), state: 'closed' })
  const { task: kept, ...older } = t.grant()
  expect(await taskNow(t.place, t.run(), older as Policy)).toEqual({ is: 'same' })
  expect(itemProblem(older as Policy, t.root, t.store)).toContain('bound after the grant')
  t.write('queue', [])
  expect((await taskNow(t.place, t.run(), older as Policy)).is).toBe('unlisted')
  t.write('queue', 'broken')
  expect((await taskNow(t.place, t.run(), older as Policy)).is).toBe('unread')
  t.write('queue', [])
  // What a grant did not see does not run either.
  await t.bind('tasks.item', 'echo other')
  const changed = { ...older, task: kept } as Policy
  expect((await taskNow(t.place, t.run(), changed)).is).toBe('unlisted')
  expect(itemProblem(changed, t.root, t.store)).toContain('changed after the grant')
  expect(itemProblem(t.grant(), t.root, t.store)).toBeNull()
})

it('opens a draft with a note of the text that changed', async () => {
  const t = await tracker()
  t.write('T-1', { ...task({ title: 'Trim every title' }), state: 'open' })
  for (const marksReady of [false, true])
    expect(await taskStop(t.place, t.run(), t.grant(), marksReady)).toEqual({
      note: 'The text of its task changed after it was taken.',
    })
  // With people taken too, somebody new does not stop it.
  t.write('T-1', { ...task({ assignees: ['grace'] }), state: 'open' })
  const had = t.run({ tracker: task({ assignees: [] }) })
  expect((await taskStop(t.place, had, t.grant(), false)).stop?.message).toContain('to grace.')
  expect(await cli(['config', 'set', 'queue-assigned', 'take'], memoryIo(t.root, t.env))).toBe(0)
  expect(await taskStop(t.place, had, t.grant(), false)).toEqual({})
})

it('opens a draft of a task that cannot be read, and never marks it ready', async () => {
  const t = await tracker()
  const pr = { url: 'https://github.com/example/fixture/pull/7' }
  expect(await taskStop(t.place, t.run(), t.grant(), false)).toEqual({
    note: 'Its task T-1 could not be read again.',
  })
  expect((await taskStop(t.place, t.run({ pr }), t.grant(), true)).stop).toMatchObject({
    ...{ reason: 'endpoint', waiting: true },
    message: 'Its task T-1 could not be read again. Its pull request stays a draft until then.',
  })
})

it('stops when who opened it is no longer trusted, and goes on with the text that a person accepts', async () => {
  const t = await tracker()
  const by = (author: string, more: object = {}) =>
    t.write('T-1', { ...task(more), state: 'open', author })
  const set = async (value: string) =>
    expect(
      await cli(['config', 'set', 'queue-authors', value, '--user'], memoryIo(t.root, t.env)),
    ).toBe(0)
  const grant = { ...t.grant(), authors: ['ada,visitor'] }
  await set('ada,visitor')
  by('visitor')
  expect(await taskNow(t.place, t.run(), grant)).toEqual({ is: 'same' })
  await set('ada')
  expect(await taskNow(t.place, t.run(), grant)).toMatchObject({
    is: 'changed',
    message:
      'Its task T-1 changed after the factory took it. Opened by visitor, who is not in queue-authors.',
  })
  expect((await taskStop(t.place, t.run(), grant, false)).stop?.reason).toBe('person')
  // The command of one task can leave out who opened it, and the queue had said it.
  t.write('T-1', { ...task(), state: 'open' })
  const taken = t.run({ tracker: { ...task(), author: 'visitor' } })
  expect(await taskNow(t.place, taken, grant)).toMatchObject({ is: 'changed' })
  expect(await taskNow(t.place, t.run({ tracker: { ...task(), author: 'ada' } }), grant)).toEqual({
    is: 'same',
  })
  by('visitor')
  // What wl made by itself was never of somebody else.
  expect(await taskNow(t.place, t.run({ maintenance: { routine: 'updates' } }), grant)).toEqual({
    is: 'same',
  })
  acceptText(t.place, task())
  expect(await taskNow(t.place, t.run(), grant)).toEqual({ is: 'same' })
  by('visitor', { body: 'Another text.' })
  expect(await taskNow(t.place, t.run(), grant)).toMatchObject({ is: 'changed' })
})

it('goes on with what a policy of before the setting began', async () => {
  const t = await tracker()
  t.write('T-1', { ...task(), state: 'open' })
  const { authors: _, ...before } = t.grant()
  expect(await taskNow(t.place, t.run(), before)).toEqual({ is: 'same' })
})
