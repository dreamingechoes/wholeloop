// A factory that works alone looks every day whether its environment still holds, and waits if not (#610).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { watchFixture } from './watch-fixture.js'

const HOUR = 3_600_000

it('takes nothing new once a limit stops working, and tells it', async () => {
  const f = watchFixture()
  const queue = await configureFactory(f, QUEUE.slice(0, 1))
  await f.notifier()
  const folder = join(dirname(f.log), 'box')
  const box = join(folder, 'fixture-box')
  mkdirSync(folder)
  writeExecutable(box, readFileSync('test/fixtures/run/environment.mjs', 'utf8'))
  writeFileSync(join(folder, 'image'), 'the image')
  // The trial is of the clients that the turns will use, so it has to know this one.
  await f.scripted('config', 'set', 'run-client', 'opencode', '--user')
  for (const point of ['run.agent', 'run.project'])
    await f.scripted('config', 'bind', point, 'command', box, '--user')
  await f.scripted('policy', 'grant', '--points', 'spec', '--until', 'planned', '--isolated')
  const trials = () =>
    readFileSync(join(folder, 'environment.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.includes('"purpose":"turn","run":"trial-')).length
  const door = join(folder, 'turns-lets-elsewhere')
  let status = ''
  let sameDay = 0
  const start = Date.now()
  const until = (at: number) => async (now: number) => {
    // The hours of a watch pass without real time, and nothing else is left to do in them.
    if (now - start < at) actions.unshift(until(at))
  }
  const actions: ((now: number) => unknown)[] = [
    () => {
      sameDay = trials()
      writeFileSync(door, '')
    },
    until(25 * HOUR),
    () => writeFileSync(queue, JSON.stringify(QUEUE.slice(0, 2))),
    // A service can come back in a moment, so the factory tells it when the next pass finds the same.
    () => {},
    async () => {
      status = await f.scripted('status')
      rmSync(door)
    },
    f.stop,
  ]
  // A pass each hour, because a day of them every five minutes would prove the same.
  await f.watch(actions, { start, args: ['--interval', '60'] })
  // The second task arrives the next day. The same image on the same day is not tried again, whatever happened to it.
  expect(sameDay).toBe(1)
  expect(status).toMatch(/Nothing new since/)
  expect(status).toContain('example.com answered')
  // The task keeps its place, and nobody is asked about it.
  expect(f.sent()).toEqual([
    expect.objectContaining({
      WHOLELOOP_NOTIFY_KIND: 'paused',
      WHOLELOOP_NOTIFY_TEXT: expect.stringContaining('example.com answered'),
    }),
  ])
}, 60_000)
