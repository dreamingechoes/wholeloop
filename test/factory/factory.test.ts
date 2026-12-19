// Exercise intake and publication on disposable repositories, native records and a fixture tracker.
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, factorySmoke, QUEUE } from '../../measure/smoke/factory.js'
import { prepareFixture } from '../../measure/smoke/fixture.js'
import { report, type Step } from '../../measure/smoke/run.js'
import { run } from '../../src/cli/run.js'
import { sameRepositoryIssue } from '../../src/plan/issue.js'
import { taskSlug } from '../../src/plan/naming.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent, writeRepositoryState } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'

function fixture() {
  const bin = tempDir()
  const binary = join(bin, 'opencode')
  copyFileSync('test/fixtures/run/opencode.mjs', binary)
  chmodSync(binary, 0o755)
  // The scripted person answers in a fixture terminal, even when the gate runs inside a client.
  writeFileSync(join(bin, 'ps'), '#!/bin/sh\nprintf "1 login\\n"\n', { mode: 0o755 })
  const project = prepareFixture(
    process.cwd(),
    tempDir(),
    'opencode',
    undefined,
    join(process.cwd(), 'dist', 'wl.mjs'),
  )
  const log = join(bin, 'turns')
  project.env.PATH = `${bin}${delimiter}${project.env.PATH}`
  project.env.WL_TEST_RUN_LOG = log
  // The actual native turn still runs the compiled CLI. Dispatch the controller in-process
  // so its repeated setup and resume calls avoid extra Node startup in the gate.
  return {
    ...project,
    log,
    async command(args: string[]) {
      const io = memoryIo(project.project, project.env)
      const code = await run(args, io)
      return { code, output: io.stdout.join('\n') }
    },
  }
}

const [firstTask, secondTask] = QUEUE
const replies = (f: ReturnType<typeof fixture>) =>
  listRuns(f.store, { repo: f.project }).filter(({ tracker }) => tracker)

it.concurrent('takes two labelled items to drafts and reworks a review finding within the policy limit', async () => {
  const f = fixture()
  mkdirSync(join(f.project, '.github'), { recursive: true })
  writeFileSync(
    join(f.project, '.github/pull_request_template.md'),
    '## Why\n\n## Changes\n\n## Verification\n',
  )
  const steps: Step[] = []
  await factorySmoke(f, 'opencode', 'fixture/local', steps)
  expect(f.pullRequests().every(({ isDraft }) => isDraft)).toBe(true)
  expect(steps[0]?.phase).toBe('draft')
  const markdown = report('Factory', 'fixture v1', 'fixture/local', 'fixture store', steps, 'draft')
  expect(markdown).toContain('The queue, origin and pull requests were fixtures.')
  expect(markdown).toMatch(/Total from wl factory report: \d+s, 24 output tokens\./)
  expect(markdown).not.toContain('No cost was recorded.')
  const runs = replies(f)
  expect(new Set(runs.map(({ worktree }) => worktree)).size).toBe(2)
  expect(runs.map(({ tracker }) => tracker?.id).sort()).toEqual(['31', '32'])
  const first = runs.find(({ tracker }) => tracker?.id === '31')
  expect(first).toMatchObject({
    slug: 'collapse-repeated-spaces-task-titles',
    branch: 'fix/31-collapse-repeated-spaces-task-titles',
    issue: 31,
  })
  expect(f.git('log', '-1', '--format=%B', first?.branch ?? '')).toMatch(/Closes #31$/)
  expect(
    f
      .pullRequests()
      .find(({ head }) => head === first?.branch)
      ?.body.trimEnd(),
  ).toMatch(/Closes #31$/)
  const headlessBody = f.pullRequests().find(({ head }) => head === first?.branch)?.body
  expect(headlessBody).toContain('## Verification')
  expect((await f.command(['pr', first?.slug ?? '', '--update', '--no-wait'])).code).toBe(0)
  expect(f.pullRequests().find(({ head }) => head === first?.branch)?.body).toBe(headlessBody)
  expect(runs.every(({ policyDecisions }) => policyDecisions?.[0]?.point === 'spec')).toBe(true)
  expect(existsSync(`${f.env.WL_SMOKE_TASKS}.comments`)).toBe(false)
  const restarted = JSON.parse((await f.command(['factory', '--json'])).output)
  expect(restarted.items).toEqual([])
  expect(restarted.factory.reason).toBe('empty')
  expect(replies(f)).toHaveLength(2)
  const original = replies(f).find(({ tracker }) => tracker?.id === '31')
  const name = original?.slug ?? ''
  f.wl(
    'policy',
    'grant',
    '--until',
    'ready',
    '--points',
    'spec,ready',
    '--attempts',
    '2',
    '--tokens',
    '16000,32000',
    '--hours',
    '0.5,1',
  )
  expect(f.wl('policy', 'show')).toContain('Practical endpoint: ready after your wl policy review.')
  f.wl('policy', 'review', name, '--finding', 'Improve the wording.')
  const reworked = await f.command(['run', name, '--json'])
  expect(JSON.parse(reworked.output), reworked.output).toMatchObject({
    endpoint: 'draft',
    stop: { reason: 'person', fingerprint: expect.any(String) },
  })
  const updated = replies(f).find(({ tracker }) => tracker?.id === '31')
  expect(updated?.commit).not.toBe(original?.commit)
  expect(updated?.branch).toBe(original?.branch)
  expect(updated?.history).toHaveLength(2)
  expect(readFileSync(f.log, 'utf8')).toContain(
    'Address the recorded review finding: Improve the wording.',
  )
  expect(JSON.parse(reworked.output).stop.next).toContain(`wl run ${name} --reply "approve"`)
  const ready = await f.command(['run', name, '--reply', 'approve', '--json'])
  expect(JSON.parse(ready.output), ready.output).toMatchObject({
    endpoint: 'ready',
    stop: { reason: 'endpoint' },
  })
  expect(f.pullRequests().find(({ head }) => head === original?.branch)?.isDraft).toBe(false)
  f.wl('policy', 'review', name, '--finding', 'Another finding.')
  const exhausted = await f.command(['run', name, '--json'])
  expect(JSON.parse(exhausted.output), exhausted.output).toMatchObject({
    stop: { reason: 'limit' },
  })
}, 30_000)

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
  configureFactory(f, tasks)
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
  f.wl('policy', 'grant', '--points', 'spec', '--until', 'planned', '--runs', '4')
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
    expect(current).toMatchObject({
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
}, 30_000)

it.concurrent('runs a second item while one waits for the person, and honors daily intake and comments', async () => {
  const f = fixture()
  const queue = configureFactory(f, [
    { ...firstTask, body: `fixture question\n${firstTask.body}` },
    { ...secondTask, url: 'https://tracker.invalid/tasks/32' },
    { ...firstTask, number: 34, url: 'https://github.com/example/fixture/issues/34' },
  ])
  f.env.WL_TEST_RUN_WAVE = '2'
  f.wl('policy', 'grant', '--points', 'spec', '--runs', '2', '--comment')
  const result = await f.command(['factory', '--parallel', '2', '--client', 'opencode', '--json'])
  const report = JSON.parse(result.output)
  expect(result.code, result.output).toBe(0)
  expect(report.factory).toMatchObject({
    phase: 'stopped',
    reason: 'limit',
    message: 'The daily run limit is 2.',
  })
  expect(report.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: '31',
        endpoint: 'none',
        stop: expect.objectContaining({ reason: 'person' }),
        comment: 'sent',
      }),
      expect.objectContaining({ id: '32', endpoint: 'draft', comment: 'sent' }),
    ]),
  )
  const runs = replies(f)
  expect(runs.find(({ tracker }) => tracker?.id === '31')?.planningWorktree).toBeTruthy()
  const external = runs.find(({ tracker }) => tracker?.id === '32')
  expect(external?.worktree).toBeTruthy()
  expect(external?.branch).toBe('fix/32-normalize-empty-task-titles')
  expect(f.git('log', '-1', '--format=%B', external?.branch ?? '')).toMatch(
    /Refs https:\/\/tracker.invalid\/tasks\/32$/,
  )
  expect(
    f
      .pullRequests()
      .find(({ head }) => head === external?.branch)
      ?.body.trimEnd(),
  ).toMatch(/Refs https:\/\/tracker.invalid\/tasks\/32$/)
  const comments = readFileSync(`${queue}.comments`, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(comments).toHaveLength(2)
  expect(comments).toContainEqual({ id: '31', body: expect.stringContaining('--reply') })
  expect(comments).toContainEqual({ id: '32', body: expect.stringContaining('Pull request:') })
  await f.command(['factory', '--parallel', '2', '--client', 'opencode'])
  expect(readFileSync(`${queue}.comments`, 'utf8').trim().split('\n')).toHaveLength(2)
  expect(f.wl('factory', 'report', '--since', '2099-01-01')).toBe(
    'Factory stopped. The daily run limit is 2.\nTotal: 0s, 0 output tokens.',
  )
  expect(f.wl('factory', 'report')).toContain('spec decided by policy')
  expect(JSON.parse(f.wl('status', '--json')).factory.phase).toBe('stopped')
}, 30_000)

it.each(['requested', 'revoked', 'expired', 'changed'] as const)(
  'closes intake when %s while reading the queue',
  async (kind) => {
    const f = fixture()
    const file = configureFactory(f)
    const active = join(f.project, '..', 'queue-active')
    f.env.WL_SMOKE_TASK_SIGNAL = active
    f.wl('policy', 'grant', '--points', 'spec')
    const completion = f.command(['factory', '--client', 'opencode', '--json'])
    const until = Date.now() + 4000
    while (!existsSync(active) && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 20))
    expect(existsSync(active)).toBe(true)
    if (kind === 'requested') f.wl('factory', 'stop')
    else if (kind === 'revoked') f.wl('policy', 'revoke')
    else if (kind === 'changed') f.wl('policy', 'grant', '--points', 'spec')
    else {
      const policy = storedPolicy(f.store, f.project)
      writeRepositoryState(f.store, 'policy', f.project, {
        ...policy,
        expiresAt: '2020-01-01T00:00:00Z',
      })
    }
    writeFileSync(`${active}.continue`, file)
    const completed = JSON.parse((await completion).output)
    expect(completed.factory).toMatchObject({
      phase: 'stopped',
      reason: kind === 'requested' ? 'requested' : 'policy',
    })
    expect(completed.items).toEqual([])
    expect(replies(f)).toHaveLength(0)
  },
)

it.each([
  { flag: '--tokens', value: '4,4', tokens: 4, seconds: 1, reason: '4 output token' },
  { flag: '--hours', value: String(2 / 3600), tokens: 1, seconds: 2, reason: '2s time' },
])('stops intake at the daily $reason limit', async ({ flag, value, tokens, seconds, reason }) => {
  const f = fixture()
  configureFactory(f)
  f.wl('policy', 'grant', '--points', 'spec', flag, value)
  const id = 'previous-work-fixture'
  appendEvent(f.store, id, f.project, {
    type: 'plan.started',
    slug: 'previous-work',
    workType: 'fix',
    idea: 'Previous work',
    issue: null,
  })
  appendEvent(f.store, id, f.project, { type: 'headless.started', client: 'opencode', model: null })
  appendEvent(f.store, id, f.project, {
    type: 'headless.turn',
    turn: {
      step: 'plan',
      at: new Date().toISOString(),
      seconds,
      tokens,
      recorded: [],
    },
  })
  const completed = JSON.parse(
    (await f.command(['factory', '--client', 'opencode', '--json'])).output,
  )
  expect(completed.factory).toMatchObject({
    reason: 'limit',
    message: expect.stringContaining(reason),
  })
  expect(replies(f)).toHaveLength(0)
})

it.concurrent('fast-forwards the reviewed integration branch and unblocks its dependent slice', async () => {
  const f = fixture()
  const root = f.project
  const queue = configureFactory(f, [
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
  f.wl(
    'policy',
    'grant',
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
  f.wl('policy', 'review', 'tidy-title-spaces')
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
}, 40_000)

it.concurrent('answers the repository approval stop from the terminal', async () => {
  const f = fixture()
  configureFactory(f, [firstTask], 'spec')
  const grant = f.wl(
    'policy',
    'grant',
    '--until',
    'planned',
    '--points',
    'spec,ready',
    '--attempts',
    '2',
  )
  expect(grant).toContain(
    'spec: not delegated, .wholeloop/config.json sets approvals to spec. To delegate it, run wl config set approvals none, or remove the point.',
  )
  expect(grant).toContain('Practical endpoint: planned after your spec approval.')
  f.env.WL_TEST_RUN_MODE = 'force-policy'
  const intake = JSON.parse((await f.command(['factory', '--client', 'opencode', '--json'])).output)
  const name = intake.items[0].slug
  expect(intake.items[0].stop).toMatchObject({
    reason: 'person',
    next: `wl run ${name} --reply "<answer>"`,
  })
  delete f.env.WL_TEST_RUN_MODE
  const approved = await f.command([
    'run',
    name,
    '--reply',
    'I approve the spec as written.',
    '--json',
  ])
  const draft = JSON.parse(approved.output)
  expect(draft, approved.output).toMatchObject({
    endpoint: 'planned',
    stop: { reason: 'endpoint' },
  })
}, 30_000)

it.each([
  ['git@github.com:example/fixture.git', 'https://github.com/example/fixture/issues/31', 31],
  ['https://github.com/example/fixture.git', 'https://github.com/example/fixture/issues/31', 31],
  ['ssh://git@github.com/example/fixture.git', 'https://github.com/other/fixture/issues/31', null],
  [
    'https://github.com/example/fixture.git',
    'https://tracker.invalid/example/fixture/issues/31',
    null,
  ],
  ['https://github.com/example/fixture.git', 'https://github.com/example/fixture/issues/32', null],
] as const)('resolves a closing issue only when %s matches %s', (remote, url, expected) => {
  expect(
    sameRepositoryIssue(remote, { id: '31', title: firstTask.title, body: firstTask.body, url }),
  ).toBe(expected)
})

it('keeps tracker title slugs readable and distinct on a collision', () => {
  expect(taskSlug('Label the home link', '12', () => false)).toBe('label-home-link')
  expect(taskSlug('Label the home link', '12', (name) => name === 'label-home-link')).toBe(
    'label-home-link-12',
  )
  expect(taskSlug('Éclairage', '13', () => false)).toBe('eclairage-task')
})
