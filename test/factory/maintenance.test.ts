// The factory starts what the routines propose within its grant, and never past a draft.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, OPEN_QUESTION, QUEUE } from '../../measure/smoke/factory.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { listRuns } from '../../src/state/runs.js'
import { writeRepositoryState } from '../../src/state/store.js'
import { proposed } from '../maintenance/fixture.js'
import { watchFixture } from './watch-fixture.js'

const [firstTask] = QUEUE
const HOURS = ['--hours', '0.5,1']
const spec = ['policy', 'grant', '--points', 'spec', '--until', 'planned', ...HOURS]

async function routine(items: unknown[] = [proposed('titles-1'), proposed('titles-2')]) {
  const f = watchFixture()
  const output = join(f.project, '..', 'proposals.json')
  const count = join(f.project, '..', 'readings')
  const prints = (value: unknown) => writeFileSync(output, JSON.stringify(value))
  prints(items)
  const bind = (source = `echo read >> ${count}; cat ${output}`) =>
    f.scripted('config', 'bind', 'maintenance.dependencies', 'command', source, '--user')
  await bind()
  await f.scripted('config', 'set', 'approvals', 'none')
  f.saveSetup()
  const factory = async (...args: string[]) => {
    const result = await f.command(['factory', '--client', 'opencode', '--json', ...args])
    return { code: result.code, report: JSON.parse(result.output) }
  }
  const taken = () =>
    listRuns(f.store, { repo: f.project }).flatMap(({ maintenance }) => maintenance?.item ?? [])
  return { ...f, prints, bind, factory, taken, readings: count }
}

it.concurrent('starts nothing from a routine that the policy does not name', async () => {
  const f = await routine()
  await configureFactory(f, [firstTask])
  await f.scripted(...spec)
  const { report } = await f.factory()
  expect(report.items.map(({ id }: { id: string }) => id)).toEqual(['31'])
  expect(f.taken()).toEqual([])
}, 20_000)

it.concurrent('keeps the weekly number in parallel and after a restart, behind the queue', async () => {
  const f = await routine([1, 2, 3].map((number) => proposed(`titles-${number}`)))
  await configureFactory(f, [firstTask])
  await f.scripted(...spec, '--maintain', 'dependencies=2')
  const { report } = await f.factory('--parallel', '3')
  expect(report.items).toHaveLength(3)
  expect(report.items).toContainEqual(
    expect.objectContaining({
      id: 'dependencies/titles-1',
      endpoint: 'planned',
      maintenance: expect.objectContaining({ routine: 'dependencies', item: 'titles-1' }),
    }),
  )
  expect(f.taken().sort()).toEqual(['titles-1', 'titles-2'])
  // A new policy and a new process count the same records.
  await f.scripted(...spec, '--maintain', 'dependencies=2')
  await f.factory()
  expect(f.taken()).toHaveLength(2)
  expect(await f.scripted('policy', 'show')).toContain(
    'Maintenance dependencies: 2 of 2 started in seven days, 2 of 2 unfinished or in a draft.',
  )
}, 20_000)

it.concurrent('waits for a free place, also when the week is over', async () => {
  const f = await routine()
  await f.scripted(...spec, '--maintain', 'dependencies=1', '--expires', '30')
  const days: number[] = []
  const wait = () => {
    days.push(f.taken().length)
  }
  const result = await f.watch(
    [
      ...Array.from({ length: 8 }, () => wait),
      async () => {
        wait()
        await f.scripted('drop', f.runFor('dependencies/titles-1').slug, 'Not now')
      },
      async () => {
        wait()
        await f.stop()
      },
    ],
    { args: ['--interval', '1440'] },
  )
  expect(result.code, result.text).toBe(0)
  // The first draft still waits after seven days. The next one starts once it is dropped.
  expect(days).toEqual([...Array(9).fill(1), 2])
}, 20_000)

it.concurrent('reads a routine once a day, however often it passes', async () => {
  const f = await routine([])
  await f.scripted(...spec, '--maintain', 'dependencies=1')
  const readings = () => readFileSync(f.readings, 'utf8').trim().split('\n').length
  const seen: number[] = []
  const result = await f.watch(
    [
      () => seen.push(readings()),
      () => seen.push(readings()),
      () => seen.push(readings()),
      async () => {
        seen.push(readings())
        await f.stop()
      },
    ],
    { args: ['--interval', String(9 * 60)] },
  )
  expect(result.code, result.text).toBe(0)
  expect(seen).toEqual([1, 1, 1, 2])
}, 20_000)

it.concurrent('stops a routine whose command changed, and goes on with the queue', async () => {
  const f = await routine()
  const queue = await configureFactory(f, [])
  await f.scripted(...spec, '--maintain', 'dependencies=1')
  await f.bind(`cat ${join(f.project, '..', 'proposals.json')}`)
  writeFileSync(queue, JSON.stringify([firstTask]))
  const { report } = await f.factory()
  expect(report.items.map(({ id }: { id: string }) => id)).toEqual(['31'])
  expect(report.notes ?? report.factory.notes).toContain(
    'Maintenance dependencies: Its command changed after the grant. Review it and grant a policy again.',
  )
  await f.scripted('policy', 'revoke')
  expect((await f.factory()).code).toBe(3)
  expect(f.taken()).toEqual([])
}, 20_000)

it.concurrent('says why a proposal or a routine stays outside', async () => {
  const f = await routine([
    { ...proposed('a'), body: 'It is behind.' },
    proposed('b', 'Update b', 'perf'),
    { ...proposed('c'), body: 'Type: fix\n\nIt is behind.' },
  ])
  await f.scripted(...spec, '--kinds', 'fix', '--maintain', 'dependencies=3')
  const notes = async () => {
    const { report } = await f.factory()
    return (report.notes ?? report.factory.notes).join('\n')
  }
  const told = await notes()
  expect(told).toContain('a was not started. It needs a Type line, such as Type: chore.')
  expect(told).toContain('b was not started. The policy does not cover perf work.')
  expect(told).toContain('c was not started. It needs written acceptance criteria.')
  expect(f.taken()).toEqual([])
}, 20_000)

it.concurrent.each([
  ['draft', 'spec,result', []],
  ['ready', 'spec,result,ready', []],
  ['integrated', 'spec,result,ready,integrate', ['--integration', 'review/queue']],
])(
  'ends at the draft when the policy reaches %s',
  async (until, points, extra) => {
    const f = await routine([proposed('titles-1')])
    await f.scripted(
      ...['policy', 'grant', '--points', points, '--until', until, ...HOURS, ...extra],
      ...['--maintain', 'dependencies=1'],
    )
    const { report } = await f.factory()
    expect(report.items[0], JSON.stringify(report)).toMatchObject({ endpoint: 'draft' })
    const run = f.runFor('dependencies/titles-1')
    expect(run.pr?.url).toBeTruthy()
    expect(run.ready).toBeFalsy()
    expect(run.integrated).toBeFalsy()
    expect(f.pullRequest()).toMatchObject({ isDraft: true, baseRefName: 'main' })
    expect(await f.scripted('log', run.slug)).toContain(
      'Started from the maintenance routine dependencies, under the policy',
    )
  },
  20_000,
)

it.concurrent('keeps to the daily runs of the policy, and stops when it expires', async () => {
  const f = await routine([1, 2, 3].map((number) => proposed(`titles-${number}`)))
  await f.scripted(...spec, '--runs', '2', '--maintain', 'dependencies=3')
  const { report } = await f.factory('--parallel', '2')
  expect(report.factory, JSON.stringify(report)).toMatchObject({ reason: 'limit' })
  expect(f.taken()).toHaveLength(2)
  await f.scripted(...spec, '--runs', '5', '--maintain', 'dependencies=3')
  writeRepositoryState(f.store, 'policy', f.project, {
    ...storedPolicy(f.store, f.project),
    expiresAt: '2020-01-01T00:00:00Z',
  })
  expect((await f.factory()).code).toBe(3)
  expect(f.taken()).toHaveLength(2)
}, 20_000)

it.concurrent('parks a proposal that asks, names the routine and goes on with the answer', async () => {
  const f = await routine([{ ...proposed('empty-title'), body: OPEN_QUESTION.body }])
  await f.notifier()
  await f.scripted(...spec, '--maintain', 'dependencies=1')
  const slug = () => f.runFor('dependencies/empty-title').slug
  let status = ''
  const result = await f.watch([
    async () => {
      status = await f.scripted('status', slug())
      expect((await f.command(['answer', slug(), 'Use Untitled.'])).code).toBe(0)
    },
    f.stop,
  ])
  expect(result.code, result.text).toBe(0)
  expect(status).toContain('maintenance dependencies')
  expect(status).toContain(`wl answer ${slug()}`)
  expect(f.sent()).toHaveLength(1)
  expect(f.sent()[0]?.WHOLELOOP_NOTIFY_TEXT).toMatch(/^Maintenance dependencies: Which character/)
  expect(result.report.escalations).toMatchObject([{ ended: { how: 'answered' } }])
  expect(result.report.items).toMatchObject([
    { endpoint: 'planned', maintenance: { routine: 'dependencies', item: 'empty-title' } },
  ])
}, 20_000)
