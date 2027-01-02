// The task that wl makes for a team can end up closed, in another place or nowhere (#690).
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { chooseItems } from '../../src/factory/choose.js'
import { controller } from '../helpers/crash.js'
import { SLUG } from '../helpers/flow.js'
import { measuredChange, TRACK } from '../learn/policy-fixture.js'
import { reported, signalled } from '../signals/fixture.js'

const change = measuredChange()
const URL = 'https://tasks.example/T-1'

async function tracked(answer?: object | string) {
  const f = await change('--follow-ups')
  const file = join(f.temp, 'item')
  const says = (item: object | string) =>
    writeFileSync(file, typeof item === 'string' ? item : JSON.stringify(item))
  if (answer !== undefined) {
    says(answer)
    const command = `echo "$WHOLELOOP_TASK_ID" >> "${file}.read"; cat "${file}"`
    await f.say(['config', 'bind', 'tasks.item', 'command', command, '--user'])
    await f.say([
      ...['policy', 'grant', '--without-walls', '--until', 'learned', '--points', 'release,learn'],
      ...['--expires', '30', '--follow-ups'],
    ])
  }
  return {
    ...{ ...f, says },
    seen: () => f.run().seen?.find(({ action }) => action === 'task'),
    free: () => {
      const queue = [
        { id: 'T-1', title: 'One', body: '- [ ] It works', url: URL },
        { id: 'T-2', title: 'Two', body: '- [ ] It works', url: 'https://tasks.example/T-2' },
      ]
      const reading = { root: f.repo, store: f.store, env: {}, said: new Map() }
      return chooseItems({ queue, reading, notes: [] }).free.map(({ item }) => item.id)
    },
  }
}
const item = (more: object = {}) => ({
  ...{ id: 'T-1', title: 'Try again: Collapse repeated spaces in task titles', body: '', url: URL },
  ...{ state: 'open', card: 'Ready', ...more },
})

it('says that the task was seen, in the column where it was put', async () => {
  const f = await tracked(item())
  await f.pass()
  const title = f.run().nextTask?.title
  f.says(item({ title }))
  await f.pass(0.1)
  expect(f.seen()).toMatchObject({ result: 'seen', asked: title, where: 'in the tracker' })
  expect(f.free()).toEqual(['T-1', 'T-2'])
})

it.each([
  ['with another title', item({ title: 'Something else' }), `${URL} is “Something else”`],
  ['that is closed', { state: 'closed' }, `${URL} is closed`],
  ['in another column', { card: 'Backlog' }, `${URL} is in Backlog, and not in Ready`],
  ['that is not there', '', `there is no task in ${URL}`],
])('tells once of a task %s, and leaves it alone', async (_, answer, found) => {
  const f = await tracked(typeof answer === 'string' ? answer : item(answer))
  await f.pass()
  const title = f.run().nextTask?.title
  if (typeof answer === 'object' && !('title' in answer)) f.says(item({ title, ...answer }))
  for (const _ of [1, 2, 3]) await f.pass(0.1)
  expect(f.seen()).toMatchObject({ result: 'different', found })
  expect(f.told().filter((line) => line.includes(found))).toHaveLength(1)
  expect(f.tasks()).toHaveLength(1)
  // It waits for the person, and the rest of the queue does not.
  expect(f.free()).toEqual(['T-2'])
})

it('says that nothing reads a task without a command for it', async () => {
  const f = await tracked()
  await f.pass()
  expect(f.seen()).toMatchObject({
    result: 'not seen',
    reason: 'nothing reads one task here (tasks.item)',
  })
})

it('settles the task of a wl that ended before it heard the answer', async () => {
  const f = await change()
  await f.pass()
  const cut = join(f.temp, 'cut')
  writeFileSync(cut, '')
  const made = `${TRACK}; [ -e "${cut}" ] && { rm "${cut}"; kill -9 "$PPID"; }; true`
  await f.say(['config', 'bind', 'tasks.track', 'command', made, '--user'])
  const next = ['learn', SLUG, '--next-task']
  await f.say(next)
  const child = controller([...next, '--create'], f.repo, f.io(f.env).env)
  expect((await once(child, 'exit'))[1]).toBe('SIGKILL')
  expect([f.tasks().length, f.run().nextTask?.url]).toEqual([1, undefined])
  const file = join(f.temp, 'item')
  writeFileSync(file, JSON.stringify(item({ title: f.run().nextTask?.title })))
  await f.say(['config', 'bind', 'tasks.item', 'command', `cat "${file}"`, '--user'])
  expect(await f.say([...next, '--create'])).toContain(URL)
  const seen = f.run().seen?.find(({ action }) => action === 'task')
  expect(seen).toMatchObject({ result: 'seen' })
  expect(f.tasks()).toHaveLength(1)
  expect(await f.say(['log', SLUG])).toContain('Seen in the tracker')
})

it('keeps what was seen of the task of a signal', async () => {
  const f = signalled()
  f.prints([reported('E1')])
  await f.bind()
  const file = f.file('item')
  const url = 'https://tasks.example/S-1'
  writeFileSync(file, JSON.stringify({ id: 'S-1', title: 'Other', body: '', url, state: 'open' }))
  await f.must('config', 'bind', 'tasks.track', 'command', `echo ${url}`, '--user')
  await f.must('config', 'bind', 'tasks.item', 'command', `cat ${file}`, '--user')
  await f.must('signals', '--json')
  await f.must('signals', 'send', 'app-errors', 'E1')
  const { out } = await f.must('signals', 'send', 'app-errors', 'E1', '--create')
  expect(out).toContain(`Not known yet, because the tracker had not caught up: ${url} is “Other”.`)
  expect(f.record()?.tasks).toEqual([
    expect.objectContaining({ url, seen: expect.objectContaining({ result: 'not known' }) }),
  ])
})
