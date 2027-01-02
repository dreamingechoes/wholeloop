// wl factory stop --now leaves nothing at work, and nothing starts until the person says so (#792).
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { endNow } from '../../src/factory/end-now.js'
import { readFactory } from '../../src/state/factory.js'
import { readService } from '../../src/state/service.js'
import { readRun } from '../../src/state/store.js'
import { alive, controller, EARLIER, endedProcess, eventually } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'
import { watchFixture } from './watch-fixture.js'

const [first, second] = QUEUE
const STAY = ['factory', '--watch', '--stay', '--parallel', '2', '--client', 'opencode']
const LIMIT = 10_000

const hung = (env: NodeJS.ProcessEnv) =>
  [
    ...readFileSync(env.WHOLELOOP_TEST_RUN_LOG ?? '', { encoding: 'utf8', flag: 'a+' }).matchAll(
      /\{"hung":(\d+)\}/g,
    ),
  ].map(([, pid]) => Number(pid))

/** A check that the person has open in the same repository. It ignores an orderly end. */
function longCheck(f: ReturnType<typeof watchFixture>) {
  const pids = join(tempDir(), 'pids')
  const script = join(tempDir(), 'long')
  writeExecutable(script, `#!/bin/sh\ntrap '' TERM\necho $$ > ${pids}\nwhile :; do sleep 1; done\n`)
  const file = join(f.project, '.wholeloop', 'config.json')
  const before = existsSync(file) ? readFileSync(file) : null
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ checks: [{ name: 'long', command: script }] }))
  controller(['check'], f.project, f.env)
  return {
    pid: () => Number(readFileSync(pids, { encoding: 'utf8', flag: 'a+' })),
    /** The project as its next tasks have to find it. */
    restore: () => (before ? writeFileSync(file, before) : rmSync(file)),
  }
}

it('ends two tasks and a check in ten seconds, and goes on later from their last step', async () => {
  const f = watchFixture()
  await configureFactory(f, [first, second])
  await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'built')
  const hangs = { WHOLELOOP_TEST_RUN_HANG: 'build', WHOLELOOP_TEST_RUN_HANGS: 'each run' }
  const watch = controller(STAY, f.project, { ...f.env, ...hangs })
  const ended = once(watch, 'exit')
  await eventually(() => hung(f.env).length === 2)
  const check = longCheck(f)
  await eventually(check.pid)
  const started = Date.now()
  const result = JSON.parse(await f.scripted('factory', 'stop', '--now', '--json'))
  expect(Date.now() - started).toBeLessThan(LIMIT)
  await ended
  for (const pid of [...hung(f.env), check.pid()]) expect(alive(pid)).toBe(false)
  check.restore()
  expect(result.endedNow).toMatchObject({ left: [] })
  expect(result.endedNow.ended).toHaveLength(3)
  expect(readFactory(f.store, f.project)).toMatchObject({ phase: 'stopped', reason: 'requested' })
  const before = ['31', '32'].map((id) => f.runFor(id))
  for (const { id } of before)
    expect(readRun(f.store, id).filter(({ type }) => type === 'headless.ended')).toHaveLength(1)

  // Neither another command nor the service after a restart takes work.
  await expect(f.scripted('factory', '--client', 'opencode')).rejects.toThrow('ended everything')
  const again = controller(STAY, f.project, f.env)
  const left = once(again, 'exit')
  try {
    await eventually(() => readService(f.store, f.project)?.state === 'stopped')
    expect(hung(f.env)).toHaveLength(2)
    await f.scripted('factory', 'start')
    for (const { id } of before)
      await eventually(() => f.runFor(id === before[0]?.id ? '31' : '32').commit)
  } finally {
    again.kill('SIGTERM')
    await left
  }
  for (const [index, id] of ['31', '32'].entries()) {
    const events = readRun(f.store, f.runFor(id).id)
    expect(f.runFor(id).id).toBe(before[index]?.id)
    // The plan was approved before, so only the step that was cut begins again.
    expect(events.filter(({ type }) => type === 'plan.approved')).toHaveLength(1)
    const cut = events.find(({ type }) => type === 'headless.interrupted')
    expect(cut).toMatchObject({ interruption: { step: 'build', person: true } })
  }
})

it('ends a reader too, and works when the factory does not answer', async () => {
  const f = watchFixture()
  await configureFactory(f, [first])
  await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'built')
  await f.scripted('config', 'set', 'run-review', 'on', '--user')
  await f.scripted('config', 'set', 'review-model', 'fixture/reader', '--user')
  const watch = controller(STAY, f.project, { ...f.env, WHOLELOOP_TEST_RUN_REVIEW_HANG: '1' })
  const ended = once(watch, 'exit')
  await eventually(() => hung(f.env).length === 1)
  expect(f.runFor('31').headless?.current?.review).toBeTruthy()
  // A process that is stopped reads no signal and no file.
  watch.kill('SIGSTOP')
  expect(await endNow(f.project, f.store, f.env)).toMatchObject({ left: [] })
  await ended
  expect(hung(f.env).some(alive)).toBe(false)
})

it('names what it cannot recognise, and leaves it', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  const script = join(tempDir(), 'other')
  const pids = join(tempDir(), 'pids')
  writeExecutable(script, `#!/bin/sh\nsh -c 'echo $$ > ${pids}; exec sleep 60' &\n`)
  const leader = spawn(script, {
    ...{ detached: true, stdio: 'ignore' as const },
  })
  await once(leader, 'exit')
  const other = () => Number(readFileSync(pids, { encoding: 'utf8', flag: 'a+' }))
  await eventually(other)
  const owner = { pid: await endedProcess(), process: EARLIER }
  mkdirSync(join(f.store, 'running'), { recursive: true })
  writeFileSync(
    join(f.store, 'running', 'aaaaaaaa-1-a-1.json'),
    JSON.stringify({
      ...{ schema: 'wholeloop/running@1', mark: 'aaaaaaaa-1-a-1', command: 'npm test', owner },
      ...{ pid: leader.pid, process: EARLIER, at: '2026-12-01T09:00:00.000Z', repo: f.project },
    }),
  )
  try {
    const { ended, left } = await endNow(f.project, f.store, f.env)
    expect(ended).toEqual([])
    expect(left.join()).toContain(`ps -fp ${other()}`)
    expect(alive(other())).toBe(true)
  } finally {
    process.kill(other(), 'SIGKILL')
  }
})
