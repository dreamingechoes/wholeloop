// A finding that the spec does not let the build correct waits for the person when the plan cannot settle it.
import { expect, it } from 'vitest'
import { FOUND, SPEC, sentBack, WHY, YES } from './replan-fixture.js'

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
