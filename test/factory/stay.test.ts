// A watch that stays waits where another would end: after a stop, without a policy and after an error.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import type { StayOptions } from '../../src/factory/stay.js'
import { pauseAfter } from '../../src/shared/clock.js'
import { ownProcess } from '../../src/shared/processes.js'
import { listRuns } from '../../src/state/runs.js'
import {
  type FactoryService,
  readService,
  saveService,
  serviceLog,
} from '../../src/state/service.js'
import { VERSION } from '../../src/version.js'
import { alive, controller, crashDuring, endedProcess, eventually } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'
import { watchFixture } from './watch-fixture.js'

const [first, second] = QUEUE
const MINUTE = 60_000
const grant = ['policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned']

it.concurrent('waits for a policy, goes on with a new one, and keeps a stop after a restart', async () => {
  const f = watchFixture()
  await configureFactory(f, [first, { ...second, blockedBy: [999] }] as never)
  const service = () => readService(f.store, f.project)
  const waiting = (message: RegExp) =>
    expect(service()).toMatchObject({
      state: 'waiting',
      message: expect.stringMatching(message),
    })
  const { code, said } = await f.stay([
    async () => {
      waiting(/^There is no policy for this repository\./)
      expect(await f.scripted('status')).toContain('Factory service: There is no policy')
      await f.scripted(...grant)
    },
    async () => {
      expect(f.runFor('31').phase).toBe('approved')
      expect(service()).toMatchObject({ state: 'watching', failures: 0 })
      expect(await f.scripted('status')).not.toContain('Factory service:')
      await f.scripted('policy', 'revoke')
    },
    async () => {
      waiting(/^Policy \S+ was revoked\. It takes no work until there is a new one/)
      await f.scripted(...grant)
    },
    async () => {
      expect(service()).toMatchObject({ state: 'watching' })
      expect(await f.scripted('factory', 'stop')).toContain(
        'It stays stopped, also after a restart, until wl factory start.',
      )
    },
    (_now, leave) => {
      expect(service()).toMatchObject({ state: 'stopped' })
      leave()
    },
  ])
  expect(code).toBe(0)
  expect(said.filter((line) => /^\S+Z (There is no|Policy|It was)/.test(line))).toHaveLength(3)
  expect(service()).toMatchObject({ state: 'ended' })

  // The next process reads that the person stopped it, and goes on once they start it.
  const again = await f.stay([
    async () => {
      expect(service()).toMatchObject({ state: 'stopped' })
      expect(await f.scripted('factory', 'start')).toContain('The factory goes on.')
    },
    async (_now, leave) => {
      expect(service()).toMatchObject({ state: 'watching' })
      leave()
      await f.stop()
    },
  ])
  expect(again.code).toBe(0)
})

it.concurrent('leaves its work when the system ends it, and goes on with it at the next start', async () => {
  const f = watchFixture()
  await configureFactory(f, [first])
  await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'built')
  const stay = ['factory', '--watch', '--stay', '--client', 'opencode']
  const client = await crashDuring('build', stay, f.project, f.env, undefined, 'SIGTERM')
  // Its end is not recorded as an error of the client, which would leave the run to the person.
  expect(f.runFor('31').headless?.stop).toBeUndefined()
  expect(readService(f.store, f.project)).toMatchObject({ state: 'ended', failures: 0 })
  await eventually(() => !alive(client))
  const next = controller(stay, f.project, f.env)
  const exited = once(next, 'exit')
  try {
    await eventually(() => f.runFor('31').commit)
    await eventually(() => f.runFor('31').headless?.stop?.reason === 'endpoint')
    next.kill('SIGTERM')
    expect((await exited)[0]).toBe(0)
  } finally {
    next.kill('SIGKILL')
  }
  const log = readFileSync(serviceLog(f.store, f.project), 'utf8')
  expect(log).toContain('Recovering')
  expect(readService(f.store, f.project)).toMatchObject({ state: 'ended', failures: 0 })
})

/** Each entry of `works` is a start of the watch: how long it worked before its error. */
async function failing(
  f: ReturnType<typeof watchFixture>,
  start: number,
  works: number[],
  actions: Parameters<typeof f.stay>[0],
) {
  let now = start
  const watch: StayOptions['watch'] = async ({ io }) => {
    const minutes = works.shift()
    if (minutes === undefined) throw new Error('It started more often than expected')
    now = (io.clock?.now() ?? now) + minutes * MINUTE
    if (minutes) await io.clock?.sleep(now, () => false)
    throw new TypeError('The queue is not a list')
  }
  const idle = () => {}
  return f.stay([...(works[0] ? [idle] : []), ...actions], { start, watch }).catch(String)
}

it.concurrent('starts again later each time after an error, and gives up with one notice', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.notifier()
  await f.scripted(...grant)
  await f.scripted('config', 'set', 'factory-restarts', '2')
  const service = () => readService(f.store, f.project)
  // Early enough for the word of the person, which has the real time, to come after all of it.
  const start = Date.now() - 300 * MINUTE
  // Each one is a process of its own, which the system starts again.
  expect(await failing(f, start, [0], [])).toContain('The queue is not a list')
  expect(service()).toMatchObject({
    ...{ state: 'pausing', failures: 1, failure: 'The queue is not a list.' },
    until: new Date(start + MINUTE).toISOString(),
  })
  expect(await failing(f, start + 10_000, [0], [() => {}])).toContain('not a list')
  expect(service()).toMatchObject({
    failures: 2,
    until: new Date(start + 3 * MINUTE).toISOString(),
  })
  // Long work before the error says that it was not failing.
  expect(await failing(f, start + 3 * MINUTE, [61], [])).toContain('not a list')
  expect(service()).toMatchObject({ failures: 1 })
  const later = start + 100 * MINUTE
  for (const round of [0, 1]) await failing(f, later + round * 10 * MINUTE, [0], [])
  expect(service()).toMatchObject({ failures: 3 })
  expect(f.sent()).toEqual([])
  for (const _ of [1, 2])
    await failing(
      f,
      later + 60 * MINUTE,
      [],
      [
        async (_now, leave) => {
          expect(service()).toMatchObject({ state: 'gave up', told: 'sent' })
          expect(await f.scripted('status')).toContain(
            'It failed 3 times in a row and takes no more work. The last time: The queue is not a list. Go on with wl factory start.',
          )
          leave()
        },
      ],
    )
  expect(f.sent()).toEqual([
    expect.objectContaining({
      WHOLELOOP_NOTIFY_KIND: 'paused',
      WHOLELOOP_NOTIFY_NEXT: 'wl factory start',
    }),
  ])
  // The word of the person is what lets it try again.
  await failing(
    f,
    later + 90 * MINUTE,
    [0],
    [
      async () => {
        await f.scripted('factory', 'start')
      },
    ],
  )
  expect(service()).toMatchObject({ state: 'pausing', failures: 1 })
})

it.concurrent.each([
  ['a killed one', 'watching', 0, { state: 'pausing', failures: 1 }],
  ['one that ended with the machine', 'watching', MINUTE, { state: 'waiting', failures: 0 }],
  ['one that was only waiting', 'waiting', 0, { state: 'waiting', failures: 0 }],
] as const)('knows %s from a failure', async (_name, state, booted, expected) => {
  const f = watchFixture()
  const at = Date.now()
  const since = new Date(at - 1000).toISOString()
  const record: FactoryService = {
    pid: await endedProcess(),
    started: since,
    since,
    state,
    failures: 0,
  }
  saveService(f.store, f.project, record)
  expect(await f.scripted('status')).toContain('The factory service is not running')
  await f.stay(
    [
      (_now, leave) => {
        expect(readService(f.store, f.project)).toMatchObject({
          ...expected,
          pid: ownProcess().pid,
          wl: VERSION,
        })
        leave()
      },
    ],
    { start: at, booted: at - MINUTE + booted },
  )
})

it.concurrent('ends the turn with its own wl, and begins the next one with the wl that was installed', async () => {
  const f = watchFixture()
  await configureFactory(f, [first])
  await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'built')
  const installed = tempDir()
  cpSync('dist', join(installed, 'dist'), { recursive: true })
  // The stand-in of the client uses the wl of this repository, and only a patch writes in the same records.
  const [seven, eight] = [7, 8].map((patch) => VERSION.replace(/^(\d+\.\d+).*/, `$1.${patch}`)) as [
    string,
    string,
  ]
  const write = (version: string) => {
    const core = join(installed, 'dist', 'core.mjs')
    const code = readFileSync('dist/core.mjs', 'utf8')
    writeFileSync(core, code.replace(`"${VERSION}"`, `"${version}"`))
    writeFileSync(join(installed, 'package.json'), JSON.stringify({ version }))
  }
  write(seven)
  const program = join(installed, 'dist', 'wl.mjs')
  // The turn is at work until the next version is there, however slow this computer is.
  const held = join(installed, 'held')
  writeFileSync(held, '')
  const env = { ...f.env, WHOLELOOP_TEST_RUN_HELD: held }
  const start = () =>
    spawn(process.execPath, [program, 'factory', '--watch', '--stay', '--client', 'opencode'], {
      ...{ cwd: f.project, env, stdio: 'ignore' },
    })
  const turns = () => f.events(f.runFor('31').slug)
  const begun = () =>
    turns().flatMap((event) => (event.type === 'headless.turn-started' ? [event] : []))
  const before = start()
  const ended = once(before, 'exit')
  let after: ReturnType<typeof start> | undefined
  try {
    await eventually(() => listRuns(f.store, { repo: f.project }).length && begun().length)
    write(eight)
    rmSync(held)
    // An error is what makes the system start it again.
    expect((await ended)[0]).toBe(4)
    expect(begun().map(({ step, wl }) => [step, wl])).toEqual([['plan', seven]])
    expect(turns().filter(({ type }) => type === 'headless.turn')).toHaveLength(1)
    expect(f.runFor('31').headless?.stop).toMatchObject({
      updated: true,
      message: `wl ${seven} was replaced by wl ${eight}.`,
    })
    expect(await f.scripted('status')).toContain('waits for the wl that was installed')
    expect(readService(f.store, f.project)).toMatchObject({ state: 'ended', failures: 0 })
    after = start()
    await eventually(() => f.runFor('31').headless?.stop?.reason === 'endpoint')
    expect(begun().map(({ step, wl }) => [step, wl])).toEqual([
      ['plan', seven],
      ['build', eight],
    ])
    expect(readService(f.store, f.project)).toMatchObject({ wl: eight, before: seven })
  } finally {
    before.kill('SIGKILL')
    after?.kill('SIGKILL')
  }
  const log = readFileSync(serviceLog(f.store, f.project), 'utf8')
  expect(log).toContain(
    `wl ${seven} was replaced by wl ${eight}. The service starts again with it.`,
  )
})

it('makes the pauses grow up to an hour', () => {
  expect([1, 2, 3, 6, 7, 40].map((failures) => pauseAfter(failures) / MINUTE)).toEqual([
    1, 2, 4, 32, 60, 60,
  ])
})
