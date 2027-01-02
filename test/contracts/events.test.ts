// A log can contain both the first shapes recorded and fields added by later commands (#311).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { eventSchema } from '../../src/contracts/events.js'
import type { Schema } from '../../src/contracts/schema.js'
import { matches } from '../../src/contracts/validate.js'
import { appendEvent, type InvalidEvent, readRun } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const corpus = readFileSync(new URL('../fixtures/events/recorded.jsonl', import.meta.url), 'utf8')
const event = JSON.parse(
  readFileSync(new URL('../../schemas/event@1.json', import.meta.url), 'utf8'),
) as Schema & { title: string }

it('reads every recorded event shape against the published event contract', () => {
  const store = tempDir()
  const run = 'trim-titles-fixture'
  const dir = join(store, 'runs', run)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'events.jsonl'), corpus)
  const records = corpus
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line))
  const invalid: InvalidEvent[] = []
  expect(readRun(store, run, invalid)).toEqual(records)
  expect(invalid).toEqual([])
  expect([...new Set(records.map(({ type }) => type))].sort()).toEqual(
    eventSchema.anyOf.map(({ properties }) => properties.type.const).sort(),
  )
  // Types added after the first schema was frozen are recorded only under the current one.
  for (const record of records)
    expect(matches(record.schema === event.title ? event : eventSchema, record)).toBe(true)
  const kept = appendEvent(store, run, '/fixture', {
    type: 'check.recorded',
    attempt: 2,
    passed: true,
    tree: 'guard-tree',
    checks: [{ name: 'test', passed: true }],
    criteria: [
      {
        text: 'Keep trimming',
        status: 'passed',
        evidence: 'passes with and without the change',
        sensitivity: [{ test: 'trims titles', status: 'kept' }],
      },
    ],
  })
  expect(kept.schema).toBe('wholeloop/event@2')
  expect(matches(eventSchema, kept)).toBe(true)
  expect(readRun(store, run, invalid)).toEqual([...records, kept])
  expect(invalid).toEqual([])
})

it('skips malformed lines, reports the run and line, and tolerates a partial final append', async () => {
  const store = tempDir()
  const repo = tempRepo()
  const id = 'trim-titles-fixture'
  const log = join(store, 'runs', id, 'events.jsonl')
  const start = appendEvent(store, id, repo, { type: 'plan.started', slug: 'trim-titles' })
  const common = { schema: start.schema, at: start.at, run: id, repo }
  appendFileSync(log, '{broken}\n')
  appendFileSync(log, `${JSON.stringify({ ...common, type: 'run.dropped', reason: 7 })}\n`)
  appendFileSync(
    log,
    `${JSON.stringify({ ...common, type: 'plan.approved', hash: 'b', debug: true })}\n`,
  )
  const approved = appendEvent(store, id, repo, { type: 'plan.approved', hash: 'real' })
  appendFileSync(log, '{"schema":"wholeloop/ev')

  const invalid = [2, 3, 4].map((line) => ({ run: id, line }))
  const diagnostics: InvalidEvent[] = []
  expect(readRun(store, id, diagnostics)).toEqual([start, approved])
  expect(diagnostics).toEqual(invalid)

  const io = () => memoryIo(repo, { WHOLELOOP_HOME: store })
  const status = io()
  expect(await run(['status', '--json'], status)).toBe(0)
  expect(JSON.parse(status.stdout.join(''))).toMatchObject({
    invalidEvents: invalid,
    runs: [{ phase: 'approved', specHash: 'real' }],
  })
  const statusText = io()
  expect(await run(['status'], statusText)).toBe(0)
  expect(statusText.stderr[1]).toBe(
    `Run ${id}, line 3 of events.jsonl cannot be read, so nothing is done with that run. Correct or remove the line.`,
  )
  const doctor = io()
  expect(await run(['doctor', '--json'], doctor)).toBe(1)
  expect(JSON.parse(doctor.stdout.join('')).invalidEvents).toEqual(invalid)
  const doctorText = io()
  expect(await run(['doctor'], doctorText)).toBe(1)
  expect(doctorText.stdout.join('\n')).toContain(
    `Run ${id}, line 4 of events.jsonl cannot be read, so nothing is done with that run. Correct or remove the line.`,
  )
})

it('reports a complete final object of the wrong shape even without a newline', () => {
  const store = tempDir()
  const id = 'trim-titles-fixture'
  appendEvent(store, id, '/fixture', { type: 'plan.started', slug: 'trim-titles' })
  appendFileSync(join(store, 'runs', id, 'events.jsonl'), '{"type":"invented"}')
  const diagnostics: InvalidEvent[] = []
  expect(readRun(store, id, diagnostics)).toHaveLength(1)
  expect(diagnostics).toEqual([{ run: id, line: 2 }])
})

it('reads a minimum with or without the optional flow marker under event@2', () => {
  const store = tempDir()
  const id = 'minimum-origin'
  const gate = { minimum: 8, from: 'user' as const, rounds: 3, angles: [] }
  const lines = [gate, { ...gate, flow: true as const }].map((minimum) =>
    appendEvent(store, id, '/fixture', {
      type: 'build.started',
      branch: 'feat/trim',
      base: 'a',
      limit: 3,
      gate: minimum,
    }),
  )
  expect(lines.map((line) => line.schema)).toEqual(['wholeloop/event@2', 'wholeloop/event@2'])
  expect(readRun(store, id)).toEqual(lines)
})
