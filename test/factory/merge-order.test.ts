// One merge leaves the others behind main, and each of them goes on from what was merged (#646).
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { merging } from './merge-fixture.js'

it.concurrent('brings the last main into a change, checks it again and only then merges it', async () => {
  const f = await merging()
  await f.pass()
  f.others('NOTES.md', 'Notes.\n')
  await f.pass()
  // The file of somebody else is not part of the change, so its policy and its review still hold.
  expect(f.asked()).toEqual([])
  expect(f.run()).toMatchObject({ phase: 'in review', updates: 1 })
  expect(f.run().ready).toBeTruthy()
  await f.pass()
  expect(f.asked()).toHaveLength(1)
  expect(f.types().filter((type) => type === 'build.reviewed')).toHaveLength(1)
  expect(f.onMain('NOTES.md')).toBe('Notes.')
  expect(f.onMain('titles.js')).toContain('replace')
}, 60_000)

it.concurrent('leaves a change that conflicts with the one merged before it', async () => {
  const f = await merging([QUEUE[0], QUEUE[1]])
  for (let pass = 0; pass < 4; pass += 1) await f.pass()
  expect(f.asked()).toHaveLength(1)
  const left = ['31', '32'].filter((item) => !f.run(item).policyMerge)
  expect(left).toHaveLength(1)
  expect(f.stopped(left[0])).toContain('It conflicts with main.')
  expect(f.sent()).toHaveLength(1)
}, 60_000)
