// A finding that the spec does not let the build correct goes back to the plan with nobody there (#569).
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import type { RunEvent } from '../../src/state/events.js'
import { readRunFile } from '../../src/state/store.js'
import { crashDuring } from '../helpers/crash.js'
import { heard, told } from '../review/angles-fixture.js'
import { isolatePath } from './fixture.js'
import { watchFixture } from './watch-fixture.js'

const FOUND = { level: 'serious', file: 'titles.js', line: 1, note: 'A tab is not a space here.' }
const WHY = 'The spec has to say whether a tab counts.'
const [task] = QUEUE
const id = String(task?.number)
const YES = ['confirmed', 'It happens.']
const NO = ['refuted', 'It is gone.']
const SPEC = { spec: { 1: WHY } }

async function prepared(
  turns: object[],
  verdictRounds: string[][],
  { settles = true, settings = {} }: { settles?: boolean; settings?: Record<string, string> } = {},
) {
  const f = watchFixture()
  isolatePath(f)
  await configureFactory(f, [task])
  await f.notifier()
  for (const [key, value] of Object.entries({
    ...{ 'run-review': 'off', 'review-model': 'fixture/reader', 'review-minimum': '10' },
    ...{ 'review-angles': 'correctness', ...settings },
  }))
    await f.scripted('config', 'set', key, value, '--user')
  await f.scripted(
    ...['policy', 'grant', '--points', 'spec', '--until', 'draft', '--hours', '1,2'],
    ...['--runs', '4', '--attempts', '5', ...(settles ? ['--questions', 'model'] : [])],
  )
  Object.assign(
    f.env,
    told({
      correctness: { rounds: [[FOUND], []] },
      'correctness/refute': { verdictRounds },
    }),
    { WL_TEST_HELD: JSON.stringify(turns) },
  )
  return f
}

async function sentBack(...given: Parameters<typeof prepared>) {
  return finished(await prepared(...given))
}

async function finished(f: Awaited<ReturnType<typeof prepared>>) {
  const result = await f.watch([f.stop])
  expect(result.code, result.text).toBe(0)
  const run = f.runFor(id)
  const types = (...wanted: RunEvent['type'][]) =>
    f.events(run.slug).flatMap(({ type }) => (wanted.includes(type) ? [type] : []))
  return { f, run, types, stop: run.headless?.stop }
}

it('corrects the spec, goes on with the same build and tells the reviewer of the draft', async () => {
  const { f, run, types, stop } = await sentBack([SPEC, { code: '// a tab too' }], [YES, NO])
  expect(run.pr, JSON.stringify(stop)).toBeTruthy()
  expect(
    types(
      ...(['plan.approved', 'build.started', 'build.reviewed', 'build.answered'] as const),
      ...(['build.replanned', 'build.committed'] as const),
    ),
  ).toEqual([
    ...['plan.approved', 'build.started', 'build.reviewed', 'build.answered', 'build.replanned'],
    ...['plan.approved', 'build.reviewed', 'build.committed'],
  ])
  const [turn] = heard({ log: f.env.WL_TEST_RUN_LOG ?? '' }).filter(({ replans }) => replans)
  expect(turn.brief).toContain(`titles.js:1 ${FOUND.note} Why: ${WHY}`)
  // The plan has to say what it chose, or its check does not pass.
  expect(turn).toMatchObject({ status: 1, said: expect.stringContaining('what was decided') })
  // The build reads what is still open, and that the spec is another one.
  const [, corrects] = heard({ log: f.env.WL_TEST_RUN_LOG ?? '' }).filter(
    ({ corrects }) => corrects,
  )
  expect(corrects.brief).toContain(FOUND.note)
  expect(corrects.prompt).toContain('The spec changed after the review found those problems.')
  const spec = readRunFile(f.store, run.id, 'spec.md') ?? ''
  const criteria = task?.body.split('## Acceptance criteria\n').at(1)?.trim() ?? ''
  expect(criteria).toBeTruthy()
  expect(spec).toContain(criteria)
  const body = f.pullRequests()[0]?.body
  expect(body).toContain(`- titles.js:1 ${FOUND.note} Why: ${WHY}`)
  expect(body).toContain('## The spec changed during the build')
  expect(body).toContain('- Does a tab count as a space? Yes, because it looks like one.')
  expect(f.sent()).toEqual([])
}, 30_000)

it('reviews the changed spec again before the build goes on', async () => {
  const { run, types, stop } = await sentBack([SPEC, { code: '// a tab too' }], [YES, NO], {
    settings: { 'plan-minimum': '10', 'plan-angles': 'scope' },
  })
  expect(run.pr, JSON.stringify(stop)).toBeTruthy()
  expect(types('plan.reviewed', 'plan.approved', 'build.replanned', 'build.committed')).toEqual([
    ...['plan.reviewed', 'plan.approved', 'build.replanned'],
    ...['plan.reviewed', 'plan.approved', 'build.committed'],
  ])
}, 30_000)

it('goes on with the plan after its controller was killed there', async () => {
  const f = await prepared([SPEC, { code: '// a tab too' }], [YES, NO])
  await crashDuring('replan', ['factory', '--watch', '--client', 'opencode'], f.project, f.env)
  expect(f.runFor(id).replanned).toBeTruthy()
  const { run, types, stop } = await finished(f)
  expect(run.pr, JSON.stringify(stop)).toBeTruthy()
  expect(types('build.started', 'build.replanned', 'plan.approved', 'build.committed')).toEqual([
    ...['plan.approved', 'build.started', 'build.replanned', 'plan.approved', 'build.committed'],
  ])
}, 30_000)

it('asks the person the second time', async () => {
  const { f, run, types, stop } = await sentBack([SPEC, SPEC], [YES, YES])
  expect(types('build.replanned', 'build.committed')).toEqual(['build.replanned'])
  expect(stop).toMatchObject({ reason: 'person', step: 'build' })
  expect(stop?.message).toContain('The spec already changed once during this build.')
  expect(f.sent()[0]?.WHOLELOOP_NOTIFY_TEXT).toContain(WHY)
  expect(run.specHash).toBeTruthy()
}, 30_000)

it('asks the person without a grant that settles questions', async () => {
  const { f, types, stop } = await sentBack([SPEC], [YES], { settles: false })
  expect(types('build.replanned', 'build.committed')).toEqual([])
  expect(stop?.message).toContain(`- titles.js:1 ${FOUND.note} Why: ${WHY}`)
  expect(stop?.next).toContain('wl plan approve')
  expect(f.sent()[0]?.WHOLELOOP_NOTIFY_TEXT).toContain(FOUND.note)
}, 30_000)
