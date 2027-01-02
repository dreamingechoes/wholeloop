// Exercise intake and publication on disposable repositories, native records and a fixture tracker.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { listRuns } from '../../src/state/runs.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { fixture } from './fixture.js'

const [firstTask, secondTask] = QUEUE
const replies = (f: ReturnType<typeof fixture>) =>
  listRuns(f.store, { repo: f.project }).filter(({ tracker }) => tracker)

it.concurrent('runs a second item while one waits for the person, and honors daily intake and comments', async () => {
  const f = fixture()
  const queue = await configureFactory(f, [
    { ...firstTask, body: `fixture question\n${firstTask.body}` },
    { ...secondTask, url: 'https://tracker.invalid/tasks/32' },
    { ...firstTask, number: 34, url: 'https://github.com/example/fixture/issues/34' },
  ])
  f.env.WHOLELOOP_TEST_RUN_WAVE = '2'
  // Nobody reads this plan, so a line that its model corrects after the check is checked again.
  f.env.WHOLELOOP_TEST_LATE_EDIT = 'A late correction.'
  // Its second task is in another tracker, so only a name can say whose tasks count.
  await f.scripted('config', 'set', 'queue-authors', 'maintainer', '--user')
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--runs',
    '2',
    '--comment',
  )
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
  expect(readRunFile(f.store, external?.id ?? '', 'spec.md')).toContain('A late correction.')
  expect(
    readRun(f.store, external?.id ?? '').filter(
      (event) => event.type === 'plan.checked' && event.approvalHash,
    ),
  ).toHaveLength(2)
  expect(external?.branch).toBe('fix/32-normalize-empty-task-titles')
  expect(f.git('log', '-1', '--format=%B', external?.branch ?? '')).toMatch(
    /Refs https:\/\/tracker.invalid\/tasks\/32$/,
  )
  expect(f.pullRequests().find(({ head }) => head === external?.branch)?.body).toMatch(
    /^Refs https:\/\/tracker.invalid\/tasks\/32\n\nRepeated spaces/,
  )
  const comments = readFileSync(`${queue}.comments`, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(comments).toHaveLength(2)
  expect(comments).toContainEqual({ id: '31', body: expect.stringContaining('--reply') })
  expect(comments).toContainEqual({ id: '32', body: expect.stringContaining('Pull request:') })
  await f.command(['factory', '--parallel', '2', '--client', 'opencode'])
  expect(readFileSync(`${queue}.comments`, 'utf8').trim().split('\n')).toHaveLength(2)
  expect(await f.scripted('factory', 'report', '--since', '2099-01-01')).toBe(
    'Factory stopped. The daily run limit is 2.\nTotal: 0s, 0 output tokens.',
  )
  expect(await f.scripted('factory', 'report')).toContain('spec decided by policy')
  expect(JSON.parse(await f.scripted('status', '--json')).factory.phase).toBe('stopped')
})
