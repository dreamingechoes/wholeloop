// An environment that does not start is not the fault of a task, so the factory takes nothing new (#609).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { watchFixture } from './watch-fixture.js'

it('waits for the environment of the turns, and asks again by itself', async () => {
  const f = watchFixture()
  await configureFactory(f, QUEUE.slice(0, 2))
  await f.notifier()
  await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned')
  const folder = join(dirname(f.log), 'box')
  mkdirSync(folder)
  writeExecutable(
    join(folder, 'fixture-box'),
    readFileSync('test/fixtures/run/environment.mjs', 'utf8'),
  )
  writeFileSync(join(folder, 'turn-fails'), '')
  const source = 'cd "$WHOLELOOP_WORKTREE" && sh -c "$WHOLELOOP_COMMAND"'
  await f.scripted('config', 'bind', 'run.agent', 'command', join(folder, 'fixture-box'), '--user')
  await f.scripted('config', 'bind', 'run.project', 'command', source, '--user')
  const starts = () =>
    readFileSync(join(folder, 'environment.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.includes('"purpose":"turn"')).length
  let status = ''
  let tried = 0
  let told: unknown[] = ['nothing yet']
  await f.watch([
    async () => {
      status = await f.scripted('status')
      tried = starts()
      told = f.sent()
      rmSync(join(folder, 'turn-fails'))
    },
    f.stop,
  ])
  expect(status).toContain('fixture-box')
  expect(status).toMatch(/Nothing new since/)
  // One task found it, and the other one was not taken.
  expect(tried).toBe(1)
  expect(starts()).toBeGreaterThan(1)
  // Nobody is asked for anything in a task that has nothing wrong.
  expect(told).toEqual([])
})
