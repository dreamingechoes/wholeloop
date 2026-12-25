// Before a turn, a run looks whether what the trial saw is still there (#610).
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { closes, left, opens, PLACE, told, updates, walled } from './environment-fixture.js'
import { idea } from './headless-fixture.js'
import { type Fixture, grant, only } from './recovery-fixture.js'

const trials = (f: Fixture) =>
  told(f).filter(({ purpose, run }) => purpose === 'turn' && run.startsWith('trial-')).length

it('tries again when the image changes, and starts no turn when something gets through', async () => {
  const f = await walled()
  await grant(f, 'planned', '--isolated')
  expect(trials(f)).toBe(1)
  updates(f, 'another')
  opens(f, 'turns', 'file')
  const { result } = await f.invoke(idea)
  expect(trials(f)).toBe(2)
  expect(result.turns).toEqual([])
  expect(result.stop).toMatchObject({
    message: `The limits of ${PLACE} do not hold, so no turn starts there.\n- files outside the worktree, in the turns: a file of your home folder was read and a file was written in your home folder`,
    project: { kind: 'service', environment: PLACE },
  })
  closes(f, 'turns', 'file')
  const again = await f.invoke(['run', only(f).slug])
  expect(again.result.stop).toMatchObject({ reason: 'person', step: 'plan' })
  expect(trials(f)).toBe(3)
  expect(left(f)).toEqual([])
})

it('does not try again what is the same', async () => {
  const f = await walled()
  updates(f, 'the image')
  await grant(f, 'planned', '--isolated')
  await f.invoke(idea)
  expect(trials(f)).toBe(1)
})

it.each(['run.agent', 'run.project'])('tries again when %s has another command', async (point) => {
  const f = await walled()
  await grant(f, 'planned', '--isolated')
  await f.invoke(['config', 'bind', point, 'command', `exec ${PLACE}`, '--user'])
  const { result } = await f.invoke(idea)
  expect(trials(f)).toBe(2)
  expect(result.stop).toMatchObject({ reason: 'person', step: 'plan' })
})

it('starts nothing once the binding is gone', async () => {
  const f = await walled()
  await grant(f, 'planned', '--isolated')
  await f.invoke(['config', 'bind', 'run.agent', 'none', '--user'])
  const { result } = await f.invoke(idea)
  expect(result.turns).toEqual([])
  expect(result.stop.message).toBe('The turns have no environment: run.agent is not bound.')
})

it('asks an environment that says nothing of itself for the versions of its clients', async () => {
  const f = await walled()
  await grant(f, 'planned', '--isolated')
  const client = join(dirname(f.log), 'opencode')
  const text = readFileSync(client, 'utf8')
  // The fixtures of all the tests share one file, so this one gets its own.
  rmSync(client)
  writeFileSync(client, text.replace('opencode run fixture', 'opencode another'), { mode: 0o755 })
  await f.invoke(idea)
  expect(trials(f)).toBe(2)
})
