// An attempt that nobody watches ends its run by itself: with a pull request, with its reason, or with
// what the person has to correct (#605). The factory reads the same endings.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { goalPath, openWorkFolder, specPath } from '../../src/workspace/paths.js'
import { SPEC } from '../helpers/flow.js'
import { run } from '../helpers/temp.js'
import { fixture } from '../run/headless-fixture.js'
import { GOAL } from './fixture.js'
import { goalText } from './goal-text.js'

const SLUG = 'collapse-spaces-in-titles'

// The build of the fixture makes titles.js longer.
async function attempt(
  target: string,
  { command = 'wc -c < titles.js', fails = true, limit = '1', planned = true } = {},
) {
  const { root, store, invoke, log } = await fixture()
  const must = async (...args: string[]) => {
    const { code, result } = await invoke(args)
    if (code) throw new Error(`${args.join(' ')}: ${JSON.stringify(result)}`)
    return result
  }
  await must('config', 'set', 'limit', limit)
  await must('config', 'bind', 'metric.title-size', 'command', command)
  const config = readFileSync(join(root, '.wholeloop/config.json'), 'utf8')
  run(root, 'git', ['commit', '--quiet', '-am', 'bind the measure'])
  run(root, 'git', ['push', '--quiet', 'origin', 'HEAD'])
  expect(config).toContain('title-size')
  await must('goal', 'start', GOAL, 'Another size')
  openWorkFolder(root, GOAL)
  writeFileSync(
    goalPath(root, GOAL),
    goalText({
      measure: `- [ ] Its size — checked by metric "title-size" ${target}`,
      guardrails: 'None',
    }),
  )
  await must('goal', 'check', GOAL)
  await must('goal', 'approve', GOAL)
  await must('plan', 'start', SLUG, '--type', 'fix', '--for', GOAL, 'Collapse spaces')
  const spec = SPEC.replace('## Context', '## Expected gain\nSome bytes.\n\n## Context')
  if (planned) {
    writeFileSync(specPath(root, SLUG), spec)
    await must('plan', 'approve', SLUG)
  }
  await must(
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec,result',
    '--until',
    'draft',
    '--hours',
    '0.1',
    '--attempts',
    '1',
  )
  const { result } = await invoke(['run', SLUG], {
    WHOLELOOP_TEST_RUN_SPEC: spec,
    ...(fails ? { WHOLELOOP_TEST_RUN_GIVES_UP: '1' } : {}),
  })
  const turns = readFileSync(log, 'utf8')
  return { result, turns, recorded: findRun(store, root, SLUG) }
}

it('opens a pull request when it helped', async () => {
  const { result, recorded } = await attempt('at least 60', { fails: false })
  expect(result.stop).toMatchObject({ reason: 'endpoint' })
  expect(recorded?.lastCheck?.goal?.result).toBe('gain')
  expect(recorded?.pr).not.toBeNull()
})

it('ends with its reason when it did not help', async () => {
  const { result, recorded } = await attempt('at most 10')
  expect(result.stop).toMatchObject({
    reason: 'limit',
    message: expect.stringContaining('not proposed: the number got worse'),
    next: `wl goal ${GOAL} shows what is left.`,
  })
  expect(recorded).toMatchObject({ phase: 'dropped', pr: null })
  // The turn that ended it was paid for like any other.
  expect(result.turns).toHaveLength(1)
})

it('ends when the policy allows no more tries, though the build does', async () => {
  const { result, recorded } = await attempt('at most 10', { limit: '3' })
  expect(result.stop.reason).toBe('limit')
  expect(recorded).toMatchObject({ phase: 'dropped', attempts: 1, limit: 1 })
})

it('stops for the person when the measure failed', async () => {
  const { result, recorded } = await attempt('at most 10', {
    command: 'test $(wc -c < titles.js) -lt 50 && wc -c < titles.js',
  })
  expect(result.stop).toMatchObject({
    reason: 'person',
    message: expect.stringContaining(`Nobody knows whether the change helps ${GOAL}`),
  })
  expect(recorded).toMatchObject({ phase: 'building', attempts: 0 })
})

it('plans from the goal and its history', async () => {
  const { turns } = await attempt('at least 60', { planned: false })
  const { step, prompt } = JSON.parse(turns.split('\n')[0] ?? '')
  expect(step).toBe('plan')
  expect(prompt).toContain(`work/${SLUG}/attempt.md: the goal that this change is for`)
})
