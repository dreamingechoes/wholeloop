// A real watch process holds the queue, survives as a stale record when killed, and can be replaced.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory } from '../../measure/smoke/factory.js'
import { readFactory } from '../../src/state/factory.js'
import { watchFixture } from './watch-fixture.js'

it('refuses a second watch, reports a stale one and lets a new one replace it', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.scripted('policy', 'grant', '--points', 'spec')
  const children: ReturnType<typeof spawn>[] = []
  const start = async () => {
    const child = spawn(
      process.execPath,
      [join(process.cwd(), 'dist', 'wl.mjs'), 'factory', '--watch', '--json'],
      { cwd: f.project, env: f.env, stdio: 'ignore' },
    )
    children.push(child)
    const until = Date.now() + 8000
    const ready = () => {
      const state = readFactory(f.store, f.project)
      return state?.phase === 'running' && state.watch?.pid === child.pid && state.watch?.nextPass
    }
    while (!ready() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20))
    expect(ready()).toBeTruthy()
    return child
  }
  try {
    const first = await start()
    const { started } = readFactory(f.store, f.project) ?? {}
    const second = await f.command(['factory', '--watch', '--json'])
    expect(second.code).toBe(3)
    expect(JSON.parse(second.output).message).toBe(
      `A factory watch already has this repository’s queue. It started at ${started} (process ${first.pid}).`,
    )
    expect((await f.command(['factory'])).code).toBe(3)

    first.kill('SIGKILL')
    await once(first, 'exit')
    expect(await f.scripted('status')).toContain(
      `The factory watch started at ${started} is stale: its process ${first.pid} is gone. Replace it with wl factory --watch.`,
    )
    expect(JSON.parse(await f.scripted('status', '--json')).factory.watch.stale).toBe(true)
    const single = await f.command(['factory', '--json'])
    expect(single.code).toBe(3)
    expect(JSON.parse(single.output).next).toBe('replace it with wl factory --watch.')

    const next = await start()
    expect(readFactory(f.store, f.project)?.started).not.toBe(started)
    // An interrupt asks for the same orderly end as wl factory stop, and frees the queue.
    next.kill('SIGINT')
    const [code] = await once(next, 'exit')
    expect(code).toBe(0)
    expect(readFactory(f.store, f.project)).toMatchObject({ phase: 'stopped', reason: 'requested' })
    expect((await f.command(['factory'])).code).toBe(0)
  } finally {
    for (const child of children) child.kill('SIGKILL')
  }
}, 20_000)
