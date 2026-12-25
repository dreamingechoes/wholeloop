// A finding that the spec does not let the build correct goes back to the plan with nobody there (#569).
import { expect, it } from 'vitest'
import { readRunFile } from '../../src/state/store.js'
import { crashDuring } from '../helpers/crash.js'
import { heard } from '../review/angles-fixture.js'
import {
  FOUND,
  finished,
  id,
  NO,
  prepared,
  SPEC,
  sentBack,
  task,
  WHY,
  YES,
} from './replan-fixture.js'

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
