// Exercise intake and publication on disposable repositories, native records and a fixture tracker.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { taskSlug } from '../../src/plan/naming.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { fixture } from './fixture.js'

const [firstTask, secondTask] = QUEUE
const replies = (f: ReturnType<typeof fixture>) =>
  listRuns(f.store, { repo: f.project }).filter(({ tracker }) => tracker)

it.concurrent('requeues dropped and closed items, leaves open and merged items taken', async () => {
  const f = fixture()
  const tasks = [
    firstTask,
    secondTask,
    ...[34, 35].map((number) => ({
      ...firstTask,
      number,
      url: `https://github.com/example/fixture/issues/${number}`,
    })),
  ]
  await configureFactory(f, tasks)
  const prior = tasks.map((item, index) => {
    const id = `prior-${item.number}`
    const slug = taskSlug(item.title, String(item.number), (name) =>
      replies(f).some((run) => run.slug === name),
    )
    appendEvent(f.store, id, f.project, {
      type: 'plan.started',
      slug,
      issue: item.number,
      workType: 'fix',
      tracker: { id: String(item.number), title: item.title, body: item.body, url: item.url },
    })
    if (index !== 0) {
      const url = `https://github.com/example/fixture/pull/${item.number}`
      appendEvent(f.store, id, f.project, { type: 'pr.opened', url, number: item.number })
      const folder = `${f.env.WL_SMOKE_PR}.items`
      mkdirSync(folder, { recursive: true })
      writeFileSync(
        join(folder, `${item.number}.json`),
        JSON.stringify({
          number: item.number,
          url,
          state: ['OPEN', 'CLOSED', 'OPEN', 'MERGED'][index],
        }),
      )
    }
    return { id, slug }
  })
  const dropped = prior[0]
  if (!dropped) throw new Error('Missing fixture run.')
  expect((await f.command(['drop', dropped.slug, 'Correct the item first'])).code).toBe(0)
  // The recorded prior runs are synthetic and can suggest a two-second policy from their
  // elapsed time. The requeue scenario needs an explicit budget independent of runner speed.
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--until',
    'planned',
    '--runs',
    '4',
    '--hours',
    '0.5,1',
  )
  const result = JSON.parse(
    (await f.command(['factory', '--parallel', '2', '--client', 'opencode', '--json'])).output,
  )
  expect(result.items.filter((row: { requeuedFrom?: unknown }) => row.requeuedFrom)).toHaveLength(2)
  for (const [index, item] of [firstTask, secondTask].entries()) {
    const earlier = prior[index]
    if (!earlier) throw new Error('Missing fixture run.')
    const current = result.items.find(
      (row: { id: string; requeuedFrom?: unknown }) =>
        row.id === String(item.number) && row.requeuedFrom,
    )
    expect(current, `Item ${item.number} stopped: ${JSON.stringify(current?.stop)}`).toMatchObject({
      endpoint: 'planned',
      requeuedFrom: { run: earlier.id, slug: earlier.slug },
    })
    expect(current.slug).not.toBe(earlier.slug)
  }
  expect(replies(f).find(({ id }) => id === prior[1]?.id)?.phase).toBe('closed')
  expect(result.factory.notes).toContain(
    'Item 35 already merged; queue a new item for another change.',
  )
  expect(replies(f)).toHaveLength(6)
  expect(
    JSON.parse((await f.command(['factory', '--client', 'opencode', '--json'])).output).items,
  ).toEqual([])
})
