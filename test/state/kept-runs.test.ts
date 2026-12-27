// What is kept beside the events of a run saves time and never says something else (#720).
import { appendFileSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import type { RunEvent } from '../../src/state/events.js'
import { knownRun, RunLogs } from '../../src/state/kept-runs.js'
import { projectRun } from '../../src/state/project.js'
import { recordMove } from '../../src/state/repositories.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const LATER = Date.now() + 2 * 60 * 60 * 1000
const ID = 'trim-names-1a2b3c'
let repo: string
let store: string
const events = () => join(store, 'runs', ID, 'events.jsonl')
const state = () => join(store, 'runs', ID, 'state.json')
const kept = () => statSync(state(), { throwIfNoEntry: false }) !== undefined

beforeEach(() => {
  repo = tempRepo()
  store = tempDir()
  appendEvent(store, ID, repo, { type: 'plan.started', slug: 'trim-names', idea: 'Trim names' })
  appendEvent(store, ID, repo, { type: 'run.dropped', reason: 'Not now' })
})

it('keeps the state of a run that has been quiet for an hour, and no other', () => {
  knownRun(store, ID)
  expect(kept()).toBe(false)
  const first = knownRun(store, ID, undefined, LATER)
  expect(kept()).toBe(true)
  const read: string[] = []
  expect(knownRun(store, ID, () => read.push(ID))).toEqual(first)
  expect(read).toEqual([])
  expect(first).toEqual({
    first: { type: 'plan.started', at: readRun(store, ID)[0]?.at },
    state: projectRun(readRun(store, ID)),
    invalid: [],
  })
})

it('gives the same state for each kind of event, once it was written and read', () => {
  const recorded = readFileSync('test/fixtures/events/recorded.jsonl', 'utf8').trim().split('\n')
  const starts = recorded.map((line) => JSON.parse(line) as RunEvent)
  for (const start of starts.filter(({ type }) => type.endsWith('.started'))) {
    const all = [start, ...starts.filter((event) => event !== start)]
    const worked = projectRun(all)
    expect(JSON.parse(JSON.stringify(worked))).toEqual(worked)
  }
})

describe('when what is kept is not of these events', () => {
  const cases: [string, () => void][] = [
    ['is missing', () => rmSync(state())],
    ['is cut in half', () => writeFileSync(state(), text().slice(0, text().length / 2))],
    ['is empty', () => writeFileSync(state(), '')],
    ['says something else', () => writeFileSync(state(), text().replace('dropped', 'learned'))],
    ['is of another version of wl', () => writeFileSync(state(), text().replace(/^\w+/, '0000'))],
    ['has no first line', () => writeFileSync(state(), text().split('\n')[1] ?? '')],
    [
      'is older than an event',
      () => appendEvent(store, ID, repo, { type: 'run.dropped', reason: 'Again' }),
    ],
    [
      'is of events that were changed by hand, with their size and their date',
      () => {
        const { atime, mtime } = statSync(events())
        writeFileSync(events(), readFileSync(events(), 'utf8').replace('Not now', 'Not yet'))
        utimesSync(events(), atime, mtime)
      },
    ],
  ]
  const text = () => readFileSync(state(), 'utf8')
  it.each(cases)('%s, the events are read again', async (_, change) => {
    const commands = [
      ['status', '--json'],
      ['status', '--all'],
      ['log', 'trim-names', '--json'],
    ]
    const say = async () => {
      const said: string[] = []
      for (const args of commands) {
        const io = memoryIo(repo, { WHOLELOOP_HOME: store })
        // The day of the last look moves with each one, and the rest cannot.
        io.clock = { now: () => LATER, sleep: async () => {} }
        expect(await run(args, io)).toBe(0)
        said.push(io.stdout.join('\n'))
      }
      return said
    }
    knownRun(store, ID, undefined, LATER)
    change()
    const found = knownRun(store, ID)
    expect(found.state).toEqual(projectRun(readRun(store, ID)))
    const withIt = await say()
    rmSync(state(), { force: true })
    expect(withIt).toEqual(await say())
  })
})

it('tells the lines that cannot be read, also when the rest is kept', () => {
  appendFileSync(events(), '{"type":"unknown"}\n')
  for (let look = 0; look < 2; look++) {
    knownRun(store, ID, undefined, LATER)
    const invalidEvents: { run: string; line: number }[] = []
    listRuns(store, { invalidEvents })
    expect(invalidEvents).toEqual([{ run: ID, line: 3 }])
  }
  expect(kept()).toBe(true)
})

it('follows a repository that moved after its state was kept', () => {
  knownRun(store, ID, undefined, LATER)
  const to = tempRepo()
  recordMove(store, { from: repo, to, at: new Date(LATER).toISOString() })
  expect(listRuns(store, { repo: to }).map(({ id }) => id)).toEqual([ID])
  expect(listRuns(store, { repo })).toEqual([])
})

it('reads the events of a run whose state was kept when somebody asks for them', () => {
  knownRun(store, ID, undefined, LATER)
  const logs = new RunLogs(store)
  listRuns(store, { events: logs })
  expect(logs.get(ID)).toEqual(readRun(store, ID))
})
