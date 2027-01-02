// A turn and the factory are ended by force at any moment, and nothing of them goes on after the next wl (#789).
import { once } from 'node:events'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { endLeft, listRunning } from '../../src/state/running.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { controller, eventually } from '../helpers/crash.js'
import { fixture } from './headless-fixture.js'

/** Whether somebody of this group goes on. */
const working = (group: number) => {
  try {
    process.kill(-group, 0)
    return true
  } catch {
    return false
  }
}

/** Ends wl once something of it is at work, each time a little later, and looks at what the next one leaves. */
async function endedAt(wait: number, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  const store = env.WHOLELOOP_HOME ?? ''
  const child = controller(args, cwd, env)
  const exited = once(child, 'exit')
  await Promise.race([exited, eventually(() => listRunning(store).length > 0)])
  await Promise.race([exited, new Promise((done) => setTimeout(done, wait))])
  const groups = listRunning(store).map(({ pid }) => pid)
  child.kill('SIGKILL')
  await exited
  // It can have started one more between the last look and its end.
  for (const { pid } of listRunning(store)) groups.push(pid)
  expect(await endLeft(store, env)).toEqual([])
  await eventually(() => !groups.some(working))
  expect(listRunning(store)).toEqual([])
  return groups.length
}

// Together they end twenty turns and twenty factories. The turns share one store, so they go one after another.
const PARTS = [0, 1, 2, 3]
const EACH = 5
const LIMITS = ['--runs', '50', '--tokens', '1000,999999', '--hours', '1,500']
const waits = (part: number) =>
  Array.from({ length: EACH }, (_, index) => (part * EACH + index) * 20)

it.each(PARTS)('leaves nothing of a turn, whenever it was ended (%i)', async (part) => {
  const f = await fixture()
  const env = f.environment()
  const policy = [
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'draft',
    '--points',
    'spec',
    ...LIMITS,
  ]
  expect((await f.invoke(policy)).code).toBe(0)
  let found = 0
  for (const wait of waits(part))
    found += await endedAt(
      wait,
      ['run', '--idea', `Trim the titles of list ${wait}`, '--type', 'fix'],
      f.root,
      wait % 40 ? env : { ...env, WHOLELOOP_TEST_RUN_HANG: 'plan' },
    )
  // Those whose client does not answer are always found at work.
  expect(found).toBeGreaterThanOrEqual(2)
})

it.concurrent.each(PARTS)(
  'leaves nothing of the factory, whenever it was ended (%i)',
  async (part) => {
    const f = watchFixture()
    const [task] = QUEUE
    // One is parked after two interruptions without progress, so there is another for each end.
    const tasks = Array.from({ length: EACH }, (_, index) => ({
      ...{ ...task, number: 100 + index, title: `Trim list ${index}` },
      url: `https://github.com/example/fixture/issues/${100 + index}`,
    }))
    await configureFactory(f, tasks)
    // What an ended turn used is not known, so several tasks stop at their limit, and the factory would wait.
    await f.scripted('config', 'set', 'factory-pause-after', 'off', '--user')
    const ends = ['--points', 'spec', '--until', 'draft', ...LIMITS]
    await f.scripted('policy', 'grant', '--without-walls', ...ends)
    const watch = ['factory', '--watch', '--client', 'opencode', '--json']
    let found = 0
    for (const wait of waits(part)) found += await endedAt(wait, watch, f.project, f.env)
    expect(found).toBeGreaterThan(0)
  },
)
