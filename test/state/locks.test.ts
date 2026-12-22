// A lock is only taken from a process that is certainly gone.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { processStart, processState, stopGroup } from '../../src/shared/processes.js'
import { lockRepositoryTask, repositoryLock, takeRepositoryTask } from '../../src/state/store.js'
import { alive, EARLIER, endedProcess } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'

const root = '/fixture'
let gone: number
let other: ReturnType<typeof spawn>
beforeAll(async () => {
  gone = await endedProcess()
  other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
    detached: true,
    stdio: 'ignore',
  })
  await once(other, 'spawn')
})
afterAll(() => {
  other.kill('SIGKILL')
})

/** Hold a task and replace the owner that its lock names. */
function ownedBy(owner: unknown) {
  const store = tempDir()
  const release = lockRepositoryTask(store, root, 'task')
  const path = repositoryLock(store, root, 'task')?.path ?? ''
  writeFileSync(path, typeof owner === 'string' ? owner : JSON.stringify(owner))
  return { store, path, release }
}

it('names its owner, refuses a second holder and is free after its release', () => {
  const store = tempDir()
  const release = takeRepositoryTask(store, root, 'task')
  expect(repositoryLock(store, root, 'task')).toMatchObject({
    state: 'held',
    owner: { pid: process.pid, process: processStart(process.pid), at: expect.any(String) },
  })
  expect(takeRepositoryTask(store, root, 'task')).toBeNull()
  expect(takeRepositoryTask(store, root, 'another task')).toBeTruthy()
  release?.()
  expect(repositoryLock(store, root, 'task')).toBeNull()
  expect(takeRepositoryTask(store, root, 'task')).toBeTruthy()
})

it('takes the lock of a process that is gone, and leaves the new one when the old is released', () => {
  const { store, path, release } = ownedBy({ pid: gone, at: '2026-12-01T10:00:00.000Z' })
  expect(repositoryLock(store, root, 'task')?.state).toBe('gone')
  expect(lockRepositoryTask(store, root, 'task')).toBeNull()
  expect(takeRepositoryTask(store, root, 'task')).toBeTruthy()
  expect(JSON.parse(readFileSync(path, 'utf8')).pid).toBe(process.pid)
  release?.()
  expect(repositoryLock(store, root, 'task')?.state).toBe('held')
})

it('takes the lock of a reused process id without touching that process', () => {
  const { store } = ownedBy({
    pid: other.pid,
    process: EARLIER,
    at: '2026-12-01T10:00:00.000Z',
  })
  expect(takeRepositoryTask(store, root, 'task')).toBeTruthy()
  expect(alive(other.pid ?? 0)).toBe(true)
})

it('replaces a takeover that also died', () => {
  const { store } = ownedBy({ pid: gone, at: '2026-12-01T10:00:00.000Z' })
  lockRepositoryTask(store, root, 'task takeover')
  const nested = repositoryLock(store, root, 'task takeover')?.path ?? ''
  writeFileSync(nested, JSON.stringify({ pid: gone, at: '2026-12-01T10:00:00.000Z' }))
  expect(takeRepositoryTask(store, root, 'task')).toBeTruthy()
  expect(repositoryLock(store, root, 'task takeover')).toBeNull()
})

it.each([
  ['an owner without its start', () => ({ pid: other.pid, at: '2026-12-01T10:00:00.000Z' })],
  ['an unreadable owner', () => 'not a lock'],
  ['an invalid process id', () => ({ pid: -1, at: '2026-12-01T10:00:00.000Z' })],
])('never takes over %s', (_, owner) => {
  const { store } = ownedBy(owner())
  expect(repositoryLock(store, root, 'task')?.state).toBe('unknown')
  expect(takeRepositoryTask(store, root, 'task')).toBeNull()
})

it('never takes over a lock from a version that recorded no owner', () => {
  const { store, path } = ownedBy({})
  rmSync(path)
  mkdirSync(path)
  expect(repositoryLock(store, root, 'task')).toEqual({ path, state: 'unknown' })
  expect(takeRepositoryTask(store, root, 'task')).toBeNull()
})

it('stops only the process that was recorded', async () => {
  const pid = other.pid ?? 0
  const started = processStart(pid)
  expect(processState({ pid, process: started })).toBe('same')
  expect(processState({ pid: gone, process: started })).toBe('gone')
  expect(await stopGroup({ pid })).toBe(false)
  expect(await stopGroup({ pid, process: EARLIER })).toBe('gone')
  expect(alive(pid)).toBe(true)
  const exited = once(other, 'exit')
  expect(await stopGroup({ pid, process: started })).toBe('stopped')
  await exited
  expect(alive(pid)).toBe(false)
})
