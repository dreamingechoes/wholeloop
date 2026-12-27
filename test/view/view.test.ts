// One object has to say of every piece of work what the terminal says of it, and a broken record must
// not hide the others.
import {
  appendFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { appendEvent, lockRepositoryTask, registerRepo } from '../../src/state/store.js'
import type { ViewReport } from '../../src/view/report.js'
import { SPEC } from '../helpers/flow.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { recorded, started } from '../log/log-fixture.js'
import {
  approved,
  MEASURED,
  merged,
  planned,
  proposed,
  RECORDED,
  record,
  STATES,
} from './view-fixture.js'

let f: ReturnType<typeof recorded>
beforeAll(() => {
  f = recorded()
})

/** Each case has a store of its own, and they share the repository because none of them writes in it. */
function place(repo = f.repo) {
  const store = tempDir()
  const extra = { WHOLELOOP_HOME: store }
  const json = async (...args: string[]) => {
    const { code, out, err } = await f.wl([...args, '--json'], { extra })
    expect(code, `${out}${err}`).toBe(0)
    return JSON.parse(out)
  }
  return { store, repo, extra, json, view: (): Promise<ViewReport> => json('view') }
}

/** The records. The page and the state that is kept beside the events only save time. */
function files(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes('/view'))
    .filter(({ name }) => name !== 'state.json')
    .map(({ parentPath, name }) => join(parentPath, name))
    .map((file) => `${file} ${statSync(file).mtimeMs} ${readFileSync(file, 'utf8')}`)
    .sort()
}

describe('each piece of work', () => {
  it.each(RECORDED)('$name is told as the terminal tells it', async (item) => {
    const here = place()
    record(here, item)
    const before = files(here.store)
    const { work } = await here.view()
    expect(files(here.store)).toEqual(before)
    const [entry] = work
    if (!entry) throw new Error('The work is not there.')
    expect(entry.phases.map(({ name }) => name)).toEqual([
      ...['Discover', 'Define', 'Build', 'Release', 'Learn'],
    ])
    expect({ group: entry.group, phases: entry.phases.map(({ state }) => state) }).toEqual({
      group: item.group,
      phases: [...item.phases].map((letter) => STATES[letter as keyof typeof STATES]),
    })
    const status = await here.json('status')
    expect(status.runs[0]).toMatchObject({ group: entry.group, since: entry.since })
    expect((await f.wl(['status'], { extra: here.extra })).out).toContain(entry.says)
    const next = await here.json('next')
    // Without work, wl next offers to start some, which is about no entry.
    expect(entry.next).toEqual(
      next.kind === 'idea' ? undefined : { text: next.text, command: next.command },
    )
    if (['waiting', 'stopped', 'review'].includes(item.group))
      expect(entry.ask?.commands.length).toBeGreaterThan(0)
    else expect(entry.ask).toBeUndefined()
  })
})

it('has the criteria with their proof, the story and what a stop asks', async () => {
  const here = place()
  record(here, { events: proposed })
  const { work } = await here.view()
  expect(work[0]).toMatchObject({
    title: 'Collapse spaces in titles',
    criteria: [
      {
        text: "'a  b' becomes 'a b'",
        state: 'met',
        proof: 'test "collapses spaces" passed in test',
      },
    ],
    pullRequest: 'https://github.com/example/fixture/pull/7',
    ask: { next: 'wl release trim-names', commands: ['wl release trim-names'] },
    phases: [{}, { text: 'Spec approved by you' }, { text: 'In review' }, {}, {}],
  })
  expect(work[0]?.story.map(({ text }) => text)).toEqual([
    'Plan started: Trim the names of people',
    'Spec approved by the person',
    'Build started on fix/names',
    'Committed aabbccd',
    'Pull request opened: https://github.com/example/fixture/pull/7',
  ])
})

it('says that a turn is working while its controller holds the run', async () => {
  const here = place()
  record(here, {
    events: [
      planned,
      started,
      {
        type: 'headless.turn-started',
        step: 'plan',
        reserved: { tokens: 1000, seconds: 60 },
      },
    ],
  })
  const release = lockRepositoryTask(here.store, here.repo, 'trim-names-a1b2c3')
  try {
    const { work, needs } = await here.view()
    expect(needs).toBe(0)
    expect(work[0]).toMatchObject({ group: 'working', says: 'plan turn in progress' })
    expect(work[0]?.ask).toBeUndefined()
  } finally {
    release?.()
  }
})

it('says how a criterion will be proven before any check ran', async () => {
  const here = place()
  record(here, {
    events: [planned, approved],
    document: SPEC.replace(
      '\n\n## Out of scope',
      '\n- [ ] It reads well — checked by the person\n\n## Out of scope',
    ),
  })
  const { work } = await here.view()
  expect(work[0]?.criteria).toEqual([
    { text: "'a  b' becomes 'a b'", state: 'not proven', proof: 'by test "collapses spaces"' },
    { text: 'It reads well', state: 'for the person', proof: 'by you' },
  ])
})

it('says what changed for the people who use it, and what nobody knows', async () => {
  const reading = (value: number | null, baseline: number | null, met: boolean | null) => ({
    type: 'learn.checkpoint' as const,
    checkpoint: {
      ...{ day: 7, due: '2026-12-08T10:00:00.000Z', anchor: '2026-12-01T10:00:00.000Z' },
      window: { start: '2026-12-01T10:00:00.000Z', end: '2026-12-08T10:00:00.000Z' },
      impact: [
        {
          ...{ metric: 'names-corrected', kind: 'adoption' as const, value, change: null, met },
          state: value === null ? ('unavailable' as const) : ('value' as const),
          baseline: baseline === null ? null : { value: baseline, provenance: 'measured' },
          ...{ target: 'at most 5', evidence: 'observed' as const, channel: 'command' as const },
        },
      ],
      ...{ success: [], recordedAt: '2026-12-08T10:00:00.000Z', decision: null, note: null },
    },
  })
  const cases = [
    { slug: 'better-names', events: [reading(2, 9, true)], helped: 'yes' },
    { slug: 'worse-names', events: [reading(12, 9, false)], helped: 'no' },
    { slug: 'no-baseline', events: [reading(2, null, null)], helped: 'not known yet' },
    { slug: 'no-reading', events: [reading(null, 9, null)], helped: 'not known yet' },
    { slug: 'too-early', events: [], helped: 'not known yet' },
  ]
  const here = place()
  cases.forEach(({ slug, events }, index) => {
    record(here, { events: [...proposed, merged(), ...events], document: MEASURED }, slug, index)
  })
  record(here, { events: [...proposed, merged()] }, 'nothing-to-measure')
  const { results } = await here.view()
  const told = Object.fromEntries(results.map((result) => [result.slug, result]))
  expect(Object.keys(told).sort()).toEqual(cases.map(({ slug }) => slug).sort())
  for (const { slug, helped } of cases) expect([slug, told[slug]?.helped]).toEqual([slug, helped])
  expect(told['better-names']).toMatchObject({
    day: 7,
    metrics: [
      { before: 9, after: 2, target: 'at most 5', line: { limit: 'at most', value: 5 }, met: true },
    ],
  })
  expect(told['no-baseline']?.metrics[0]?.note).toBe('It has no number from before the change.')
  expect(told['no-reading']?.metrics[0]?.note).toBe('Its value could not be read.')
  expect(told['too-early']?.metrics[0]?.note).toBe(
    'It has no number from before the change, and none after it yet.',
  )
})

describe('the work of several projects', () => {
  it('is in the order of the groups, and each project says how much needs the person', async () => {
    const here = place()
    const other = tempRepo()
    RECORDED.forEach((item, index) => {
      const repo = index % 2 ? other : here.repo
      record({ store: here.store, repo }, item, `work-${index}`, index)
      registerRepo(here.store, repo, null)
    })
    const view = await here.view()
    expect(view.work).toHaveLength(RECORDED.length)
    const groups = view.work.map(({ group }) => group)
    const order = ['waiting', 'stopped', 'working', 'review', 'other']
    expect(groups).toEqual([...groups].sort((a, b) => order.indexOf(a) - order.indexOf(b)))
    const needing = view.work.filter(({ group }) => ['waiting', 'stopped'].includes(group))
    expect(view.needs).toBe(needing.length)
    for (const { name, needs } of view.projects)
      expect(needs).toBe(needing.filter(({ project }) => project === name).length)
    const { out } = await f.wl(['view', '--no-open'], { extra: here.extra })
    expect(out).toMatch(/^\d+ things need you in 2 projects\. Read at \d\d:\d\d\.\nPage: /)
  })

  it('gives projects with the same name a longer one', async () => {
    const here = place()
    const folders = ['one', 'two'].map((name) => join(tempDir(), name, 'shop'))
    folders.forEach((repo, index) => {
      mkdirSync(repo, { recursive: true })
      record({ store: here.store, repo }, { events: [planned] }, `trim-${index}`)
    })
    const { projects } = await here.view()
    expect(projects.map(({ name }) => name).sort()).toEqual(['one/shop', 'two/shop'])
  })
})

describe('what cannot be read', () => {
  const broken: [string, (here: ReturnType<typeof place>) => void, (view: ViewReport) => void][] = [
    [
      'a line of a record',
      ({ store }) =>
        appendFileSync(join(store, 'runs', 'broken-a1b2c3', 'events.jsonl'), 'not json\n'),
      ({ work }) =>
        expect(work.find(({ slug }) => slug === 'broken')?.unreadable).toEqual([
          'Line 2 of its record cannot be read.',
        ]),
    ],
    [
      'the start of a record',
      ({ store }) =>
        writeFileSync(join(store, 'runs', 'broken-a1b2c3', 'events.jsonl'), 'not json\n'),
      ({ unreadable }) =>
        expect(unreadable).toEqual([
          { run: 'broken-a1b2c3', problem: 'Its first event cannot be read.' },
        ]),
    ],
    [
      'a whole record',
      ({ store }) => {
        const id = 'folder-a1b2c3'
        mkdirSync(join(store, 'runs', id, 'events.jsonl'), { recursive: true })
      },
      ({ unreadable }) => {
        expect(unreadable).toMatchObject([{ run: 'folder-a1b2c3' }])
        expect(unreadable?.[0]?.problem).toMatch(/EISDIR/)
      },
    ],
    [
      'a project that is gone',
      ({ store }) => record({ store, repo: '/absent/shop' }, { events: proposed }, 'far-away'),
      ({ work, projects }) => {
        expect(projects).toContainEqual({
          ...{ name: 'shop', path: '/absent/shop', needs: 0, missing: true },
        })
        const away = work.find(({ slug }) => slug === 'far-away')
        expect(away).toMatchObject({ missing: true, says: 'repository not found' })
        expect(away?.ask).toMatchObject({
          question: 'The folder of shop is not at /absent/shop.',
          commands: [],
        })
        expect(away?.next).toBeUndefined()
        expect(away?.phases[2]).toMatchObject({ state: 'current', text: 'In review' })
      },
    ],
    [
      'the standing of a factory',
      ({ store }) => {
        const folder = join(store, 'factory')
        mkdirSync(folder)
        // Every project has its own file, named after its path.
        const name = readFileSync(join(store, 'key'), 'utf8')
        writeFileSync(join(folder, `${name}.json`), '{')
      },
      ({ factory }) => {
        expect(factory).toMatchObject([{ limits: [], did: [] }])
        expect(factory[0]?.problem).toMatch(/could not be read/)
      },
    ],
    [
      'the session of a step',
      () => {},
      ({ work }) =>
        expect(work.find(({ slug }) => slug === 'complete')?.cost).toMatchObject({
          state: 'unknown',
          reason: expect.stringContaining('no session was recorded'),
        }),
    ],
  ]
  it.each(broken)('names %s and tells the rest', async (_name, damage, told) => {
    const { repositoryKey } = await import('../../src/state/repositories.js')
    const here = place()
    record(here, { events: [...proposed, merged()], document: MEASURED }, 'complete')
    record(here, { events: [planned] }, 'broken')
    writeFileSync(join(here.store, 'key'), repositoryKey(here.store, here.repo))
    damage(here)
    const view = await here.view()
    told(view)
    expect(view.work.find(({ slug }) => slug === 'complete')).toMatchObject({
      group: 'waiting',
      criteria: [{ state: 'met' }],
    })
    expect(view.results).toHaveLength(1)
  })
})

describe('the cost', () => {
  const kept = (store: string) =>
    JSON.parse(readFileSync(join(store, 'view', 'costs.json'), 'utf8'))

  it('of work that ended is kept, and read again only when its record changes', async () => {
    const here = place()
    record(here, { events: proposed })
    await here.view()
    const [id] = Object.keys(kept(here.store).costs)
    if (!id) throw new Error('No cost was kept.')
    expect(statSync(join(here.store, 'view')).mode & 0o777).toBe(0o700)
    expect(statSync(join(here.store, 'view', 'costs.json')).mode & 0o777).toBe(0o600)
    const changed = kept(here.store)
    changed.costs[id].cost = { state: 'known', tokens: 7, seconds: 1, steps: [] }
    writeFileSync(join(here.store, 'view', 'costs.json'), JSON.stringify(changed))
    expect((await here.view()).work[0]?.cost.tokens).toBe(7)
    appendEvent(here.store, id, here.repo, merged())
    expect((await here.view()).work[0]?.cost.tokens).toBeUndefined()
  })

  it('is read again from the start when what was kept is broken', async () => {
    const here = place()
    record(here, { events: proposed })
    mkdirSync(join(here.store, 'view'))
    writeFileSync(join(here.store, 'view', 'costs.json'), '{')
    expect((await here.view()).work[0]?.cost.state).toBe('unknown')
    expect(Object.keys(kept(here.store).costs)).toHaveLength(1)
  })

  it('is read again when it was kept with an earlier way to count', async () => {
    const here = place()
    record(here, { events: proposed })
    await here.view()
    const earlier = kept(here.store)
    const [id = ''] = Object.keys(earlier.costs)
    earlier.costs[id].cost = { state: 'known', tokens: 4_505_319, seconds: 1, steps: [] }
    writeFileSync(
      join(here.store, 'view', 'costs.json'),
      JSON.stringify({ ...earlier, version: '1' }),
    )
    expect((await here.view()).work[0]?.cost.tokens).toBeUndefined()
    expect(kept(here.store).version).not.toBe('1')
  })

  it('says that it is not ready when a look has no time left for it', async () => {
    const { readView } = await import('../../src/view/read.js')
    const here = place()
    record(here, { events: proposed })
    const env = { ...process.env, WHOLELOOP_HOME: here.store }
    expect(readView(env, Date.now(), -1).work[0]?.cost.state).toBe('not ready')
    expect(readView(env, Date.now()).work[0]?.cost.state).toBe('unknown')
    expect(readView(env, Date.now(), -1).work[0]?.cost.state).toBe('unknown')
  })
})
