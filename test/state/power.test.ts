// What is on the disk before a command goes on, and what a power cut can leave half written (#798).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { outsideProblems } from '../../scripts/outside.mjs'
import { eventSchema } from '../../src/contracts/events.js'
import * as durable from '../../src/shared/durable.js'
import type { NewEvent, RunEvent } from '../../src/state/events.js'
import { canRepeat } from '../../src/state/repeatable.js'
import {
  appendEvent,
  eventsFile,
  readRun,
  writeRepositoryState,
  writeUserConfig,
} from '../../src/state/store.js'
import { tempDir } from '../helpers/temp.js'

const ROOT = '/projects/titles'
const START: NewEvent = { type: 'plan.started', slug: 'trim', workType: 'fix', idea: 'Trim titles' }

/** What was asked of the disk, by the end of its path. */
function asked(store: string, act: () => void): string[] {
  const spy = vi.spyOn(durable, 'onDisk')
  try {
    act()
    return spy.mock.calls.map(([path]) => path.slice(store.length + 1))
  } finally {
    spy.mockRestore()
  }
}

it('waits for the disk with what was decided, and not with what can be done again', () => {
  const store = tempDir()
  const add = (event: NewEvent) => asked(store, () => appendEvent(store, 'trim-1', ROOT, event))
  expect(add(START)).toEqual(['runs/trim-1/events.jsonl', 'runs/trim-1', 'runs'])
  expect(add({ type: 'factory.commented', state: 'attempted' })).toEqual([
    'runs/trim-1/events.jsonl',
  ])
  expect(add({ type: 'headless.started', client: 'opencode', model: null })).toEqual([])
})

it('waits with every event that nobody said can be repeated', () => {
  const text = JSON.stringify(eventSchema)
  for (const type of [
    ...['plan.approved', 'factory.answered', 'criterion.confirmed', 'run.dropped'],
    ...['policy.merging', 'policy.merged', 'pr.opened', 'factory.moved', 'rollout.updated'],
  ]) {
    expect(text).toContain(type)
    expect(canRepeat(type as RunEvent['type'])).toBe(false)
  }
  expect(canRepeat('something.new' as RunEvent['type'])).toBe(false)
})

it('waits for a policy and its name, and only for what is inside the state of a pass', () => {
  const store = tempDir()
  const [temporary, folder, ...more] = asked(store, () =>
    writeRepositoryState(store, 'policy', ROOT, { id: 'policy-1' }),
  )
  expect(temporary).toMatch(/^policy\/.+\.tmp$/)
  expect([folder, more]).toEqual(['policy', []])
  // Its name can go back to the record before, and never to one with nothing inside.
  expect(asked(store, () => writeRepositoryState(store, 'factory', ROOT, {}))).toEqual([
    expect.stringMatching(/^factory\/.+\.tmp$/),
  ])
  expect(asked(store, () => writeUserConfig(store, {}))).toHaveLength(2)
})

it('reads a record whose last line was cut, and writes the next one after it', () => {
  const store = tempDir()
  appendEvent(store, 'trim-1', ROOT, START)
  const file = eventsFile(store, 'trim-1')
  const whole = readFileSync(file, 'utf8')
  appendFileSync(file, whole.slice(0, whole.length / 2))
  expect(readRun(store, 'trim-1').map(({ type }) => type)).toEqual(['plan.started'])
  appendEvent(store, 'trim-1', ROOT, { type: 'factory.commented', state: 'attempted' })
  expect(readRun(store, 'trim-1').map(({ type }) => type)).toEqual([
    'plan.started',
    'factory.commented',
  ])
})

it('knows by what each act outside can be looked for, and finds a new one', () => {
  expect(outsideProblems('.')).toEqual([])
  const project = (files: Record<string, string>) => {
    const root = tempDir()
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true })
      writeFileSync(join(root, name), text)
    }
    return outsideProblems(root)
  }
  const list = (acts: object, reads = {}) => ({
    'scripts/outside.json': JSON.stringify({ acts, reads }),
  })
  const opens = { 'src/new.ts': 'host.create({ branch })\n' }
  expect(project({ ...list({}), ...opens })).toEqual([
    expect.stringContaining('src/new.ts changes something on the code host'),
  ])
  expect(project({ ...list({}), 'src/run.ts': 'await runCommand(source, {})\n' })).toEqual([
    expect.stringContaining('src/run.ts runs a command'),
  ])
  const one = { does: 'open it', by: 'its branch', looks: 'the open ones' }
  expect(project({ ...list({ 'src/new.ts': [one] }), ...opens })).toEqual([])
  expect(project({ ...list({ 'src/new.ts': [{ ...one, by: '' }] }), ...opens })).toEqual([
    expect.stringContaining('not by what it can be looked for'),
  ])
  expect(project(list({ 'src/new.ts': [one] }))).toEqual([
    expect.stringContaining('which no longer acts'),
  ])
})
