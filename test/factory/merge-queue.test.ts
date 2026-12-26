// A repository with a merge queue decides when a change goes in, and wl follows it (#646).
import { expect, it } from 'vitest'
import { merging } from './merge-fixture.js'

it.concurrent('takes its place in the merge queue, and follows it', async () => {
  const f = await merging()
  f.host({ merging: { queue: true } })
  await f.pass()
  await f.pass()
  const number = f.run().pr?.number ?? 0
  expect(f.pull(number).isInMergeQueue).toBe(true)
  expect(f.run().policyMerge).toMatchObject({ queued: true })
  await f.pass()
  expect(f.run().policyMerge?.commit).toBeUndefined()
  f.pull(number, { isInMergeQueue: false })
  await f.pass()
  expect(f.stopped()).toContain('The merge queue of the code host let it out.')
  expect(f.asked()).toEqual([])
}, 60_000)
