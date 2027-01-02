// Exercise intake and publication on disposable repositories, native records and a fixture tracker.
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { fixture } from './fixture.js'

const [firstTask, secondTask] = QUEUE
const replies = (f: ReturnType<typeof fixture>) =>
  listRuns(f.store, { repo: f.project }).filter(({ tracker }) => tracker)

it.concurrent('fast-forwards the reviewed integration branch and unblocks its dependent slice', async () => {
  const f = fixture()
  const root = f.project
  const queue = await configureFactory(f, [
    {
      ...firstTask,
      body: `Initiative: title-cleanup\nSlice: tidy-title-spaces\n${firstTask.body}`,
    },
  ])
  const base = f.head()
  const initiative = 'title-cleanup-fixture'
  appendEvent(f.store, initiative, root, {
    type: 'plan.started',
    kind: 'initiative',
    slug: 'title-cleanup',
    workType: 'feat',
    idea: 'Tidy titles',
    issue: null,
  })
  appendEvent(f.store, initiative, root, {
    type: 'plan.approved',
    hash: 'checked-prd',
    workType: 'feat',
    issue: null,
    by: 'person',
    slices: [
      { slug: 'tidy-title-spaces', type: 'fix', delivers: 'Collapse repeated spaces' },
      { slug: 'default-empty-title', type: 'fix', delivers: 'Normalize empty titles' },
    ],
  })
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'integrated',
    '--integration',
    'review/queue',
    '--points',
    'spec,ready,integrate',
    '--runs',
    '3',
  )
  const args = ['factory', '--client', 'opencode', '--json']
  const pending = await f.command(args)
  expect(pending.code, pending.output).toBe(0)
  expect(JSON.parse(pending.output).items).toContainEqual(
    expect.objectContaining({
      slug: 'tidy-title-spaces',
      endpoint: 'draft',
    }),
  )
  await f.scripted('policy', 'review', 'tidy-title-spaces')
  const merged = await f.command(args)
  expect(merged.code, merged.output).toBe(0)
  expect(JSON.parse(merged.output).items).toContainEqual(
    expect.objectContaining({
      slug: 'tidy-title-spaces',
      endpoint: 'integrated',
      decisions: expect.arrayContaining([
        expect.objectContaining({ point: 'integrate', heard: 'policy' }),
      ]),
    }),
  )
  const first = replies(f).find(({ tracker }) => tracker?.id === '31')
  expect(f.git('rev-parse', 'review/queue')).toBe(first?.commit)
  expect(f.head()).toBe(base)
  expect(f.git('rev-parse', 'origin/main')).toBe(base)
  writeFileSync(
    queue,
    JSON.stringify([
      {
        ...secondTask,
        body: `Initiative: title-cleanup\nSlice: default-empty-title\n${secondTask.body}`,
      },
    ]),
  )
  const next = await f.command(args)
  expect(next.code, next.output).toBe(0)
  const dependent = replies(f).find(({ tracker }) => tracker?.id === '32')
  expect(dependent).toMatchObject({
    slug: 'default-empty-title',
    base: first?.commit,
    partOf: { run: initiative },
    phase: 'in review',
  })
  const waiting = f.pullRequests().filter(({ head }) => head === 'review/queue')
  expect(waiting).toHaveLength(1)
  expect(waiting[0]).toMatchObject({ baseRefName: 'main', isDraft: true })
  expect(waiting[0]?.body).toContain('Collapse repeated spaces')
  expect(f.git('rev-parse', 'origin/main')).toBe(base)
})
