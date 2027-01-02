// Exercise intake and publication on disposable repositories, native records and a fixture tracker.
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory } from '../../measure/smoke/factory.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent, writeRepositoryState } from '../../src/state/store.js'
import { fixture } from './fixture.js'

const replies = (f: ReturnType<typeof fixture>) =>
  listRuns(f.store, { repo: f.project }).filter(({ tracker }) => tracker)

it.each(['requested', 'revoked', 'expired', 'changed'] as const)(
  'closes intake when %s while reading the queue',
  async (kind) => {
    const f = fixture()
    const file = await configureFactory(f)
    const active = join(f.project, '..', 'queue-active')
    f.env.WL_SMOKE_TASK_SIGNAL = active
    await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec')
    const completion = f.command(['factory', '--client', 'opencode', '--json'])
    const until = Date.now() + 4000
    while (!existsSync(active) && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 20))
    expect(existsSync(active)).toBe(true)
    if (kind === 'requested') f.wl('factory', 'stop')
    else if (kind === 'revoked') f.wl('policy', 'revoke')
    else if (kind === 'changed') f.wl('policy', 'grant', '--without-walls', '--points', 'spec')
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
  await configureFactory(f)
  await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', flag, value)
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
