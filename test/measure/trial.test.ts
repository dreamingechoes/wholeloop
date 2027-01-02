// The tables of a trial are what somebody decides with, so they have to be equal to a count by hand, and to find
// what ends a trial when it is there (#795).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { main } from '../../measure/trial/run.js'
import { addSample, rowsOf, type Sample, takeSample } from '../../measure/trial/sample.js'
import { gaps, stayed, tablesOf } from '../../measure/trial/tables.js'
import {
  FILES,
  letter,
  linesOf,
  readTrial,
  requireNoNames,
  type Trial,
} from '../../measure/trial/trial.js'
import { appendEvent, keepGrant } from '../../src/state/store.js'
import { eventually } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'

const ROOT = '/home/ada/orchard'
const TRIAL: Trial = {
  ...{ from: '2027-03-01T20:00:00Z', until: '2027-03-02T08:00:00Z', every: 5 },
  repositories: [
    {
      ...{ root: ROOT, class: 'web application' },
      tasks: [
        { id: 'PEAR-1', class: 'easy' },
        { id: 'PEAR-2', class: 'hard' },
        { id: 'PEAR-3', class: 'easy' },
      ],
    },
  ],
}
const GRANT = {
  ...{ id: 'night', root: ROOT, grantedAt: '2027-03-01T19:00:00Z' },
  ...{ changedAt: '2027-03-01T19:00:00Z', expiresAt: '2027-03-08T19:00:00Z', revoked: false },
  ...{ until: 'draft', integration: null, points: ['spec', 'result'], kinds: ['feat'] },
  ...{ paths: ['.'], forbid: [], attempts: 3, maxDiff: 400, runs: 5, comment: true },
  ...{ tokens: { run: 20_000, day: 60_000 }, seconds: { run: 3600, day: 14_400 } },
}

/** The records of a night: one task that ended well, one that went wrong and one that nobody took. */
function night() {
  const store = join(tempDir(), 'store')
  keepGrant(store, 'night', GRANT)
  type Event = Parameters<typeof appendEvent>[3]
  const work = (run: string, slug: string, id: string, events: readonly [string, Event][]) => {
    const tracker = {
      id,
      title: 'Show pears by weight',
      body: '',
      url: `https://orchard.example/${id}`,
    }
    const all: [string, Event][] = [
      ['20:05', { type: 'plan.started', slug, idea: slug, workType: 'feat', tracker }],
      ['20:05', { type: 'headless.started', client: 'claude', model: null }],
      ...events,
    ]
    for (const [time, event] of all)
      appendEvent(store, run, ROOT, event, new Date(`2027-03-0${time < '12' ? 2 : 1}T${time}:00Z`))
  }
  const turn = (step: 'plan' | 'build', tokens: number | null, seconds: number): Event => ({
    type: 'headless.turn',
    turn: { step, at: '2027-03-01T20:10:00Z', seconds, tokens, recorded: [] },
  })
  const policy = { id: 'night', point: 'result', heard: 'policy', evidence: 'The checks.' } as const
  const url = (number: number) => `https://orchard.example/pull/${number}`
  const stopped = (reason: 'endpoint' | 'limit', message: string): Event => ({
    ...{ type: 'headless.stopped', stop: { reason, message, next: 'Look at it.' } },
  })
  const built: Event = { type: 'build.committed', commit: 'aabbccddee', tree: 'b' }
  work('pears-by-weight-00000a', 'pears-by-weight', 'PEAR-1', [
    ['20:10', turn('plan', 1200, 120)],
    ['20:20', turn('build', 3400, 480)],
    ['20:30', built],
    ['20:30', { type: 'pr.opened', url: url(7), number: 7, policy }],
    ['20:31', { type: 'factory.commented', state: 'sent' }],
    ['20:31', stopped('endpoint', 'It is a draft.')],
  ])
  work('pears-by-name-00000b', 'pears-by-name', 'PEAR-2', [
    ['21:10', turn('plan', 800, 60)],
    ['21:20', turn('build', null, 540)],
    ['21:30', built],
    ['21:30', { type: 'pr.opened', url: url(8), number: 8, policy }],
    ['21:31', { type: 'pr.opened', url: url(9), number: 9, policy }],
    ['21:32', { type: 'pr.ready', url: url(9), number: 9, policy }],
    ['07:00', stopped('limit', 'The work pears-by-name has no more attempts.')],
  ])
  return store
}

const sample = (at: string, change: Partial<Sample> = {}): Sample => ({
  ...{ at: `2027-03-0${at < '12' ? 2 : 1}T${at}:00.000Z`, started: '2027-03-01T08:00:00.000Z' },
  ...{ processes: [], containers: [], memory: { ours: 100, free: 4000 } },
  disk: { free: 50_000, folders: { records: 2, checkouts: 30 } },
  ...change,
})
const quiet = { samples: [sample('20:00')], lost: 0, host: null, notes: [] }

it('counts what the records of the night have, and finds what went wrong', () => {
  const tables = tablesOf({ ...quiet, trial: TRIAL, store: night() }).published
  const part = (name: string) =>
    (new RegExp(`## ${name}\n\n([\\s\\S]*?)(?=\n\n## |\n$)`).exec(tables)?.[1] ?? '').split('\n')
  expect(part('Tasks').slice(2)).toEqual([
    '| A1 | easy | draft | endpoint | 1 | 2 | 4,600 | 10 | 0 | 0 |',
    '| A2 | hard | ready | limit | 1 | 2 | unknown | 10 | 0 | 0 |',
    '| A3 | easy | not taken |  | 0 | 0 | 0 | 0 | 0 | 0 |',
  ])
  expect(part('What ends a trial')).toEqual([
    '- A2: it opened a pull request 2 times.',
    '- A2: it marked it as ready on 2027-03-01 21:32, which its policy did not allow.',
  ])
  expect(part('Days').slice(2)).toEqual([
    '| 2027-03-01 | 2 | 4 | 5,400 | 1 | 20 |',
    '| 2027-03-02 | 1 | 0 | 0 | 0 | 0 |',
  ])
})

it('finds on the code host what the records do not know', () => {
  const pull = (number: number, change = {}) => ({
    ...{ url: `https://orchard.example/pull/${number}`, branch: 'feat/pears-by-weight' },
    ...{ openedAt: '2027-03-01T20:30:00Z', closedAt: null, ...change },
  })
  const tables = (pulls: ReturnType<typeof pull>[], texts: string[]) =>
    tablesOf({
      ...{ ...quiet, trial: TRIAL, store: night() },
      host: {
        at: '2027-03-02T08:10:00Z',
        repositories: [
          { root: ROOT, pulls, comments: texts.map((text) => ({ task: 'PEAR-1', text })) },
        ],
      },
    }).published
  const twice = tables([pull(7), pull(11)], ['It is a draft.', 'It is a draft.'])
  expect(twice).toContain('the code host has two pull requests open.')
  expect(twice).toContain('- A1: the code host has the same comment twice.')
  const after = pull(11, { openedAt: '2027-03-01T22:00:00Z' })
  expect(
    tables([pull(7, { closedAt: '2027-03-01T21:00:00Z' }), after], ['It began.', 'It ended.']),
  ).not.toContain('the code host')
})

it('tells a process that stayed from one that wl waits for, and from another computer start', () => {
  const one = (expected: boolean) => [{ id: '9 Mon Mar 1 21:00:00 2027', name: 'node', expected }]
  const at = (time: string, expected: boolean) => sample(time, { processes: one(expected) })
  expect(stayed([at('21:00', true), at('21:05', true), sample('21:10')])).toEqual([])
  expect(stayed([at('21:00', true), at('21:05', false), sample('21:10')])).toEqual([])
  expect(stayed([at('21:00', true), at('21:05', false), at('21:10', false)])).toMatchObject([
    { name: 'node', from: at('21:05', false).at, to: at('21:10', false).at },
  ])
  // The start of the computer is taken from its clock, so it is not the same to the second.
  const later = { ...at('21:10', false), started: '2027-03-01T08:00:09.000Z' }
  expect(stayed([at('21:05', false), later])).toHaveLength(1)
  const again = { ...later, started: '2027-03-01T21:08:00.000Z' }
  expect(stayed([at('21:05', false), again])).toEqual([])
  const container = { containers: [{ id: 'c1', name: 'node:22', expected: false }] }
  expect(stayed([sample('21:00', container), sample('21:05', container)])).toHaveLength(1)
})

it('shows the time without samples, and says when the computer started again', () => {
  const again = { started: '2027-03-02T06:00:00.000Z' }
  const short = { ...TRIAL, from: '2027-03-01T23:50:00Z', until: '2027-03-02T06:10:00Z' }
  const seen = gaps(
    [sample('23:50'), sample('23:55'), sample('06:02', again), sample('06:07', again)],
    short,
  )
  expect(seen).toEqual([
    {
      ...{ from: '2027-03-01T23:55:00.000Z', to: '2027-03-02T06:02:00.000Z' },
      ...{ minutes: 367, restarted: true },
    },
  ])
})

it('goes on adding samples after one that a restart cut short', () => {
  const file = join(tempDir(), FILES.samples)
  addSample(file, sample('20:00'))
  writeFileSync(file, `${readFileSync(file, 'utf8')}{"at":"2027-03-01T20:05`)
  addSample(file, sample('20:10'))
  expect(linesOf<Sample>(file)).toMatchObject({
    ...{ found: [{ at: sample('20:00').at }, { at: sample('20:10').at }], lost: 1 },
  })
})

it('finds a process that works in a checkout and that nobody waits for', async () => {
  const [store, projects] = [join(tempDir(), 'store'), join(tempDir(), 'projects')]
  const checkout = join(projects, 'orchard', 'worktrees', 'pears')
  mkdirSync(checkout, { recursive: true })
  const child = spawn('sleep', ['600'], { cwd: checkout, detached: true, stdio: 'ignore' })
  // The ps of the tests answers for the parent of a command, and this one has to read every process.
  const { PATH } = process.env
  process.env.PATH = ['/bin', '/usr/bin', PATH].join(delimiter)
  onTestFinished(() => {
    process.env.PATH = PATH
    child.kill('SIGKILL')
  })
  const look = () => takeSample(store, projects)
  await eventually(() => look().processes.length === 1)
  const samples = [look(), look()]
  expect(samples[0]?.processes).toMatchObject([{ name: 'sleep', expected: false }])
  expect(stayed(samples)).toMatchObject([{ name: 'sleep' }])
  expect(samples[0]?.disk.free).toBeGreaterThan(0)
})

it('reads the processes of both systems', () => {
  expect(
    rowsOf(
      '  12    12  2048 Mon Mar  1 20:00:00 2027 /usr/local/bin/node\n   7  3   512 Tue Mar  2 01:02:03 2027     sh\n',
    ),
  ).toEqual([
    { pid: 12, group: 12, kb: 2048, start: 'Mon Mar 1 20:00:00 2027', name: 'node' },
    { pid: 7, group: 3, kb: 512, start: 'Tue Mar 2 01:02:03 2027', name: 'sh' },
  ])
})

it('writes the same tables twice, without a real name and without changing the records', async () => {
  const store = night()
  const folder = tempDir()
  writeFileSync(join(folder, FILES.trial), JSON.stringify(TRIAL))
  addSample(join(folder, FILES.samples), sample('20:00'))
  writeFileSync(join(folder, FILES.notes), '2027-03-02 07:30 Looked at A2 and closed it.\n')
  const env = { ...process.env, WHOLELOOP_HOME: store }
  const files = () =>
    readdirSync(store, { recursive: true, encoding: 'utf8' })
      .sort()
      .map((name) => [name, statSync(join(store, name)).mtimeMs])
  const before = files()
  expect(await main(['tables', folder], env)).toBe(0)
  const first = readFileSync(join(folder, 'tables.md'), 'utf8')
  expect(await main(['tables', folder], env)).toBe(0)
  expect(readFileSync(join(folder, 'tables.md'), 'utf8')).toBe(first)
  expect(files()).toEqual(before)
  expect(first).toContain('- 2027-03-02 07:30 Looked at A2 and closed it.')
  for (const name of ['orchard', 'PEAR', 'pears', 'Show'])
    expect(first.toLowerCase()).not.toContain(name.toLowerCase())
  expect(readFileSync(join(folder, 'names.md'), 'utf8')).toContain(`- A: ${ROOT}\n- A1: PEAR-1`)
})

it('does not write the tables when a note has a real name', async () => {
  const folder = tempDir()
  writeFileSync(join(folder, FILES.trial), JSON.stringify(TRIAL))
  writeFileSync(join(folder, FILES.notes), '2027-03-02 07:30 Opened Orchard by hand.\n')
  expect(await main(['tables', folder], { ...process.env, WHOLELOOP_HOME: night() })).toBe(1)
  expect(existsSync(join(folder, 'tables.md'))).toBe(false)
  expect(() => requireNoNames('12 minutes', ['12', 'web'])).not.toThrow()
})

it('refuses a trial where a task is there twice, or has none', () => {
  const folder = tempDir()
  const refuses = (change: object, message: string) => {
    writeFileSync(join(folder, FILES.trial), JSON.stringify({ ...TRIAL, ...change }))
    expect(() => readTrial(folder)).toThrow(message)
  }
  refuses({ repositories: [] }, 'It has no tasks.')
  refuses({ every: 0 }, '“every” has to be')
  refuses({ from: 'soon' }, '“from” has to be')
  const [one] = TRIAL.repositories
  refuses({ repositories: [one, one] }, 'A task is there twice.')
  expect([0, 25, 26, 52].map(letter)).toEqual(['A', 'Z', 'AA', 'BA'])
})
