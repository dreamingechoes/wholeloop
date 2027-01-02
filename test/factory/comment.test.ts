// A comment whose answer was lost is sent again only by a command that looks for its key (#689).
import { once } from 'node:events'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { listRuns } from '../../src/state/runs.js'
import { controller, eventually } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'
import { isolatePath } from './fixture.js'
import { watchFixture } from './watch-fixture.js'

const NOW = ['factory', '--client', 'opencode', '--json']

/** A tracker in a folder. Its command looks for the key, and `lost` ends wl before it can answer. */
async function tracker(repeatable: boolean) {
  const f = watchFixture()
  isolatePath(f)
  await configureFactory(f, [QUEUE[0]])
  const folder = tempDir()
  const file = (name: string) => join(folder, name)
  writeFileSync(
    file('comment.sh'),
    `cd "${folder}" || exit 1
printf '%s\\n' "$WHOLELOOP_TASK_KEY" >> asked
[ -e down ] && [ ! -e up ] && exit 1
grep -qxF "$WHOLELOOP_TASK_KEY" there 2>/dev/null || printf '%s\\n' "$WHOLELOOP_TASK_KEY" >> there
[ -e lost ] && { rm lost; kill -9 "$PPID"; }
exit 0
`,
  )
  const command = `exec sh ${file('comment.sh')}`
  await f.scripted(
    ...['config', 'bind', 'tasks.comment', 'command', command, '--user'],
    ...(repeatable ? ['--repeatable'] : []),
  )
  const grant = () =>
    f.scripted(
      'policy',
      'grant',
      '--without-walls',
      '--points',
      'spec',
      '--until',
      'planned',
      '--comment',
    )
  await grant()
  const lines = (name: string) =>
    existsSync(file(name)) ? readFileSync(file(name), 'utf8').trim().split('\n') : []
  return {
    ...{ f, grant, command },
    set: (name: string) => writeFileSync(file(name), ''),
    asked: () => lines('asked'),
    there: () => lines('there'),
    states: () =>
      f
        .events(f.runFor('31').slug)
        .flatMap((event) => (event.type === 'factory.commented' ? [event.state] : [])),
  }
}

it.concurrent.each([
  [true, 2, ['attempted', 'attempted', 'sent'], 'sent.'],
  [false, 1, ['attempted'], 'sent, and nobody knows if it arrived.'],
])(
  'with a command that can run again: %s, sends a comment that was interrupted %d times',
  async (repeatable, times, states, said) => {
    const t = await tracker(repeatable)
    t.set('lost')
    const child = controller(NOW, t.f.project, t.f.env)
    expect((await once(child, 'exit'))[1]).toBe('SIGKILL')
    expect(t.states()).toEqual(['attempted'])
    await t.f.command(NOW)
    await t.f.command(NOW)
    expect(t.states()).toEqual(states)
    expect(t.asked()).toHaveLength(times)
    // The key is the same, so the task has one comment.
    expect(t.there()).toEqual([`${t.f.runFor('31').id}:comment`])
    expect(await t.f.scripted('factory', 'report')).toContain(`Tracker comment: ${said}`)
    // Nothing reads the comments of a task, so the record says that and no more.
    const seen = t.f.runFor('31').seen?.find(({ action }) => action === 'comment')
    expect([seen?.result, seen?.reason]).toEqual(
      repeatable
        ? ['not seen', 'nothing reads the comments of a task']
        : ['not known', 'wl ended before its command did'],
    )
  },
)

it.concurrent('tries once more and no more', async () => {
  const t = await tracker(true)
  t.set('down')
  for (const _ of [1, 2, 3]) await t.f.command(NOW)
  expect(t.states()).toEqual(['attempted', 'unconfirmed', 'attempted', 'unconfirmed'])
  expect(t.asked()).toHaveLength(2)
})

it.concurrent('leaves a comment that was lost before the grant', async () => {
  const t = await tracker(true)
  t.set('down')
  await t.f.command(NOW)
  t.set('up')
  await t.grant()
  await t.f.command(NOW)
  expect(t.states()).toEqual(['attempted', 'unconfirmed'])
})

it.concurrent('takes the mark only for this command, and asks for the grant again with it', async () => {
  const t = await tracker(false)
  const bind = (point: string, ...rest: string[]) =>
    t.f.command(['config', 'bind', point, ...rest, '--repeatable', '--user', '--json'])
  expect((await bind('tasks.queue', 'command', 'true')).code).toBe(2)
  expect((await bind('tasks.comment', 'person', 'me')).code).toBe(2)
  expect((await bind('tasks.comment', 'command', t.command)).code).toBe(0)
  const { output } = await t.f.command(NOW)
  expect(output).toContain('The task bindings changed')
  expect(t.asked()).toEqual([])
})

it.concurrent('writes the comment of work that ended after a stop when the factory starts again', async () => {
  const t = await tracker(true)
  // The factory is stopped while its only task is being worked on, so its turn waits for a second line.
  const child = controller(NOW, t.f.project, { ...t.f.env, WHOLELOOP_TEST_RUN_WAVE: '2' })
  const ended = once(child, 'exit')
  await eventually(() => listRuns(t.f.store, { repo: t.f.project }).some((run) => run.headless))
  await t.f.scripted('factory', 'stop')
  appendFileSync(t.f.env.WHOLELOOP_TEST_RUN_LOG ?? '', '{"step":"plan"}\n')
  await ended
  expect(t.f.runFor('31').phase).toBe('approved')
  expect(t.asked()).toEqual([])
  await t.f.command(NOW)
  await t.f.command(NOW)
  expect(t.there()).toEqual([`${t.f.runFor('31').id}:comment`])
  expect(t.states()).toEqual(['attempted', 'sent'])
})
