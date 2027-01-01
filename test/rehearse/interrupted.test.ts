// A trial that somebody interrupts leaves no process and no folder (#688).
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { eventually } from '../helpers/crash.js'
import { EXPOSED, person } from './fixture.js'

it.concurrent.each(['SIGINT', 'SIGTERM'] as const)('ends all of it with %s', async (signal) => {
  const f = await person()
  const tmp = join(f.temp, 'own')
  mkdirSync(tmp)
  const child = spawn(
    process.execPath,
    [resolve('dist/wl.mjs'), 'policy', 'rehearse', ...EXPOSED, '--read'],
    { cwd: f.repo, env: { ...f.env, TMPDIR: tmp }, stdio: 'ignore' },
  )
  const ended = new Promise((done) => child.on('close', (_code, by) => done(by)))
  const inside = () =>
    spawnSync('ps', ['-Ao', 'command'], { encoding: 'utf8' }).stdout.includes(join(tmp, 'wl-reh'))
  await eventually(inside)
  child.kill(signal)
  expect(await ended).toBe(signal)
  await eventually(() => !inside())
  expect(readdirSync(tmp)).toEqual([])
  // Nothing was found out, so nothing is kept, and none of the person's commands ran.
  expect(f.marks()).toEqual([])
  expect(readdirSync(f.store).sort()).toEqual(['config.json', 'version.json'])
})
