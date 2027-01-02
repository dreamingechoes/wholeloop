// Exercise intake and publication on disposable repositories, native records and a fixture tracker.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { factorySmoke } from '../../measure/smoke/factory.js'
import { report, type Step } from '../../measure/smoke/run.js'
import { listRuns } from '../../src/state/runs.js'
import { fixture } from './fixture.js'

const replies = (f: ReturnType<typeof fixture>) =>
  listRuns(f.store, { repo: f.project }).filter(({ tracker }) => tracker)

it.concurrent('takes two labelled items to drafts and reworks a review finding within the policy limit', async () => {
  const f = fixture()
  // The other factory cases leave this out. Here each build also runs its new test without the change.
  await f.scripted('config', 'set', 'test-sensitivity', 'required')
  mkdirSync(join(f.project, '.github'), { recursive: true })
  writeFileSync(
    join(f.project, '.github/pull_request_template.md'),
    '## Why\n\n## Changes\n\n## Verification\n',
  )
  const steps: Step[] = []
  // Two models, so the same two items also show that the smoke gives each step its own.
  await factorySmoke(f, 'opencode', 'large', steps, undefined, { build: 'small' })
  const turns = readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line))
  expect(turns.map(({ step, client, model }) => `${step}: ${client} ${model}`).sort()).toEqual([
    'build: opencode small',
    'build: opencode small',
    'plan: opencode large',
    'plan: opencode large',
  ])
  expect(steps[0]?.actions).toContain(
    'Models: opencode large (plan) 8 output tokens in 2 turns; opencode small (build) 8 output tokens in 2 turns.',
  )
  expect(f.pullRequests().every(({ isDraft }) => isDraft)).toBe(true)
  expect(steps[0]?.phase).toBe('draft')
  const markdown = report('Factory', 'fixture v1', 'fixture/local', 'fixture store', steps, 'draft')
  expect(markdown).toContain('The queue, origin and pull requests were fixtures.')
  expect(markdown).toMatch(/Total from wl factory report: \d+s, 16 output tokens\./)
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
  expect(f.pullRequests().find(({ head }) => head === first?.branch)?.body).toMatch(/^Closes #31$/m)
  const headlessBody = f.pullRequests().find(({ head }) => head === first?.branch)?.body
  expect(headlessBody).toContain('| Pull request 1 | This pull request | wl | 0 |')
  expect(headlessBody).not.toContain('in progress')
  expect(headlessBody).toContain('## Verification')
  expect(headlessBody).toContain('fails without the change, passes with it')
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
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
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
  expect(await f.scripted('policy', 'show')).toContain(
    'Practical endpoint: ready after your wl policy review.',
  )
  await f.scripted('policy', 'review', name, '--finding', 'Improve the wording.')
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
  await f.scripted('policy', 'review', name, '--finding', 'Another finding.')
  const exhausted = await f.command(['run', name, '--json'])
  expect(JSON.parse(exhausted.output), exhausted.output).toMatchObject({
    stop: { reason: 'limit' },
  })
})
