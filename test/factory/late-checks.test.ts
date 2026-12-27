// A host lists the checks of a commit as they start, so all of them can have passed while another is still
// to come (#705).
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { broken, merging } from './merge-fixture.js'
import { hooked } from './outside-fixture.js'

const RELEASED = ['--until', 'released', '--points', 'spec,result,ready,merge,release']
const notesOf = ({ factory }: { factory: { notes?: string[] } }) => (factory.notes ?? []).join('\n')

it.concurrent('merges without a required check only when two passes read the same finished list', async () => {
  const f = await merging()
  f.host({ merging: { required: [] } })
  await f.pass()
  expect(notesOf(await f.pass())).toContain('have to say the same in the next pass')
  expect(f.asked()).toEqual([])
  // Another check is listed now, so what was read before says nothing.
  f.host({ checks: ['pass', 'pending'] })
  await f.pass()
  f.host({ checks: ['pass', 'pass'] })
  await f.pass()
  expect(f.asked()).toEqual([])
  await f.pass()
  expect(f.asked()).toHaveLength(1)
})

it.concurrent('waits for a workflow that began and has not listed its checks', async () => {
  const f = await merging()
  f.host({ merging: { required: [] }, started: { default: ['Deploy'] } })
  for (let pass = 0; pass < 3; pass += 1) await f.pass()
  expect(notesOf(await f.pass())).toContain('Deploy has not ended on')
  expect(f.asked()).toEqual([])
  f.host({ started: {} })
  await f.pass()
  await f.pass()
  expect(f.asked()).toHaveLength(1)
})

it.concurrent.each([
  ['after the merge', []],
  ['after the release', RELEASED],
])('tells a check that fails %s, and takes the change back', async (_when, grant) => {
  const f = await merging([QUEUE[0]], '--revert', ...grant)
  await f.pass()
  await f.pass()
  await f.pass()
  const merge = f.run().policyMerge
  expect(merge?.pipeline).toBe('passed')
  // The release did not wait for the time that the merge is looked at.
  expect(f.run().phase).toBe(grant.length ? 'released' : 'in review')
  f.host({ commits: { default: 'success', [merge?.commit ?? '']: 'failure' } })
  const report = await f.pass(30)
  expect(f.run().policyMerge).toMatchObject({ pipeline: 'failed', broke: true })
  expect(report.factory.message).toContain('The pipeline of main failed after the policy merged')
  expect(f.sent().filter((told) => JSON.stringify(told).includes('pipeline of main'))).toHaveLength(
    1,
  )
  await f.pass()
  expect(f.run().policyMerge?.revert?.commit).toBeTruthy()
  expect(f.onMain('titles.js')).toBe(f.git('show', `${merge?.base}:titles.js`))
})

it.concurrent('stops looking at a merge when its time is over', async () => {
  const f = await merging()
  await f.scripted('config', 'set', 'merge-watch', '30', '--user')
  await f.pass()
  await f.pass()
  await f.pass()
  const { commit = '', pipeline } = f.run().policyMerge ?? {}
  expect(pipeline).toBe('passed')
  const host = hooked(f)
  const looks = () => host.calls().filter((call) => call.includes(`commits/${commit}/`)).length
  await f.pass(1)
  const during = looks()
  expect(during).toBeGreaterThan(0)
  f.host({ commits: { default: 'success', [commit]: 'failure' } })
  await f.pass(30)
  await f.pass(30)
  expect(looks()).toBe(during)
  expect(f.run().policyMerge?.pipeline).toBe('passed')
})

it.concurrent('does not merge the way back before two passes read the same checks', async () => {
  const f = await broken('success', '--revert')
  f.host({ merging: { required: [] } })
  await f.pass()
  expect(notesOf(await f.pass())).toContain('have to say the same in the next pass')
  expect(f.asked()).toHaveLength(1)
  await f.pass()
  expect(f.asked()).toHaveLength(2)
})
