// The factory plans and builds each item with the models chosen for the steps.
import { readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { configureFactory, OPEN_QUESTION, QUEUE } from '../../measure/smoke/factory.js'
import type { Live } from '../../src/cli/progress.js'
import { run } from '../../src/cli/run.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'
import { fixture } from './fixture.js'

type Fixture = ReturnType<typeof fixture>
const started = (f: Fixture) =>
  readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line))
    .map(({ step, client, model }) => `${step}: ${client} ${model}`)
const personal = async (f: Fixture, settings: Record<string, string>) => {
  for (const [key, value] of Object.entries(settings))
    await f.scripted('config', 'set', key, value, '--user')
}
const factory = async (f: Fixture) => JSON.parse((await f.command(['factory', '--json'])).output)

it('plans in one client and builds in another, and an answer goes back to the first', async () => {
  const f = fixture()
  writeExecutable(
    join(dirname(f.log), 'claude'),
    readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
  )
  await configureFactory(f, [OPEN_QUESTION])
  await f.scripted('policy', 'grant', '--points', 'spec', '--until', 'draft', '--hours', '0.5,1')
  await personal(f, {
    'plan-client': 'claude',
    'plan-model': 'large',
    'build-client': 'opencode',
    'build-model': 'small',
  })
  const [parked] = (await factory(f)).items
  expect(parked.stop, JSON.stringify(parked)).toMatchObject({ reason: 'person', step: 'plan' })
  await personal(f, { 'plan-client': 'opencode', 'plan-model': 'later', 'build-model': 'later' })
  await f.scripted('answer', parked.slug, 'Use Untitled for an empty title.')
  // The watch resumes an answer by its id. Without one, a run does the same for its own item.
  const answered = f.command(['factory', '--watch', '--interval', '0.001', '--json'])
  while (listRuns(f.store)[0]?.headless?.stop?.reason !== 'endpoint')
    await new Promise((resolve) => setTimeout(resolve, 20))
  await f.command(['factory', 'stop'])
  const { items, total } = JSON.parse((await answered).output)
  expect(items[0]).toMatchObject({ endpoint: 'draft' })
  expect(started(f)).toEqual(['plan: claude large', 'plan: claude large', 'build: opencode small'])
  const models = [
    { client: 'claude', model: 'large', steps: ['plan'], turns: 2, tokens: 12 },
    { client: 'opencode', model: 'small', steps: ['build'], turns: 1, tokens: 4 },
  ]
  expect(items[0].cost.models).toMatchObject(models)
  expect(total.models).toMatchObject(models)
  expect(await f.scripted('factory', 'report')).toContain(
    '  Models: claude large (plan) 12 output tokens in 2 turns; opencode small (build) 4 output tokens in 1 turn.',
  )
}, 20_000)

it('reviews each build with a third model, and shows it in the report', async () => {
  const f = fixture()
  await configureFactory(f, QUEUE.slice(0, 2))
  await f.scripted('policy', 'grant', '--points', 'spec', '--until', 'draft', '--hours', '0.5,1')
  await personal(f, {
    'run-client': 'opencode',
    'plan-model': 'large',
    'build-model': 'small',
    'run-review': 'on',
    'review-model': 'reader',
  })
  const note = 'A tab is not a space here.'
  const finding = { file: 'titles.js', line: 1, note }
  f.env.WL_TEST_RUN_REVIEW = JSON.stringify([[finding], [finding]])
  f.env.WL_TEST_RUN_REVIEW_OF = QUEUE[0].title
  const { items, total } = await factory(f)
  expect(items.map(({ endpoint }: { endpoint: string }) => endpoint)).toEqual(['draft', 'draft'])
  const reviewOf = (id: string) => items.find((item: { id: string }) => item.id === id).review
  expect(reviewOf('31')).toMatchObject({ reviews: 2, open: [finding] })
  expect(reviewOf('32')).toEqual({ reviews: 1, open: [], answers: [] })
  expect(total.models).toContainEqual(
    expect.objectContaining({ model: 'reader', review: true, turns: 3 }),
  )
  const report = await f.scripted('factory', 'report')
  expect(report).toContain('Model reviews: 2, with 1 open finding. They are advice')
  expect(report).toContain(`    Open: titles.js:1 — ${note}`)
  expect(report).toContain('opencode reader (review)')
}, 20_000)

it('builds two slices of different levels at the same time, each with its own client', async () => {
  const f = fixture()
  writeExecutable(
    join(dirname(f.log), 'claude'),
    readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
  )
  const slugs = ['collapse-repeated-spaces', 'default-empty-title']
  await configureFactory(
    f,
    QUEUE.slice(0, 2).map((task, index) => ({
      ...task,
      body: `Initiative: title-cleanup\nSlice: ${slugs[index]}\n${task.body}`,
    })),
  )
  const add = (event: Parameters<typeof appendEvent>[3]) =>
    appendEvent(f.store, 'title-cleanup-fixture', f.project, event)
  const change = { workType: 'feat', issue: null } as const
  add({ type: 'plan.started', kind: 'initiative', slug: 'title-cleanup', idea: 'Tidy', ...change })
  add({
    type: 'plan.approved',
    hash: 'checked-prd',
    by: 'person',
    slices: [
      {
        slug: 'collapse-repeated-spaces',
        type: 'fix',
        delivers: 'Collapse them',
        difficulty: { level: 'easy' },
      },
      {
        slug: 'default-empty-title',
        type: 'fix',
        delivers: 'Fill it',
        after: [],
        difficulty: { level: 'hard' },
      },
    ],
    ...change,
  })
  await f.scripted('policy', 'grant', '--points', 'spec', '--until', 'draft', '--hours', '0.5,1')
  await personal(f, {
    'run-client': 'opencode',
    'build-easy-model': 'small',
    'build-hard-client': 'claude',
    'build-hard-model': 'large',
  })
  // Each build waits until the other has started, and fails when it has not.
  Object.assign(f.env, { WL_TEST_RUN_WAVE: '2', WL_TEST_RUN_WAVE_STEP: 'build' })
  // What the person's terminal would show for each step, read when it ends.
  const seen: string[] = []
  const live: Live = {
    step: (name, note) => ({
      end: (ok) => void seen.push(`${ok ? 'ok' : 'no'} ${name}: ${note?.()}`),
    }),
  }
  const io = { ...memoryIo(f.project, f.env), live }
  await run(['factory', '--parallel', '2', '--json'], io)
  const report = JSON.parse(io.stdout.join(''))
  expect(report.items, JSON.stringify(report)).toHaveLength(2)
  expect(seen.filter((line) => line.includes(': build: ')).sort()).toEqual([
    expect.stringMatching(/^ok collapse-repeated-spaces: build: opencode small · Committed /),
    expect.stringMatching(/^ok default-empty-title: build: claude large · Committed /),
  ])
  for (const item of report.items) expect(item).toMatchObject({ endpoint: 'draft' })
  expect(
    started(f)
      .filter((line) => line.startsWith('build'))
      .sort(),
  ).toEqual(['build: claude large', 'build: opencode small'])
  expect(readFileSync(f.log, 'utf8')).toContain('The difficulty is hard, as title-cleanup says')
}, 20_000)

/** Only what the fixture needs, so a client installed on this machine is not found. */
function isolatePath(f: Fixture) {
  const bin = tempDir()
  symlinkSync(process.execPath, join(bin, 'node'))
  const own = (f.env.PATH ?? '').split(delimiter).slice(0, 2)
  f.env.PATH = [...own, bin, '/usr/bin', '/bin'].join(delimiter)
}

it('needs the default client only for an item to take', async () => {
  const f = fixture()
  isolatePath(f)
  const queue = await configureFactory(f, [])
  await f.scripted('policy', 'grant', '--points', 'spec', '--until', 'draft')
  const empty = await factory(f)
  expect(empty).toMatchObject({ items: [], factory: { reason: 'empty' } })
  expect(empty.factory.notes).toBeUndefined()
  writeFileSync(queue, JSON.stringify(QUEUE.slice(0, 1)))
  expect((await factory(f)).factory.notes).toEqual([
    'Item 31: The plan step needs claude, which is not on your PATH.',
  ])
  expect(listRuns(f.store)).toEqual([])
})

it('claims nothing while the client of a later step is missing', async () => {
  const f = fixture()
  await configureFactory(f, QUEUE.slice(0, 1))
  await f.scripted('policy', 'grant', '--points', 'spec', '--until', 'draft')
  await personal(f, { 'plan-client': 'opencode', 'build-client': 'claude' })
  isolatePath(f)
  for (const args of [['factory'], ['factory', '--watch']]) {
    const { code, output } = await f.command([...args, '--json'])
    expect(code).toBe(3)
    expect(JSON.parse(output).message).toBe(
      'The build step needs claude, which is not on your PATH.',
    )
  }
  expect(listRuns(f.store)).toEqual([])
})
