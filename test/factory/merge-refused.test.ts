// The limit of the day and a refusal of the code host leave a merge for later (#646).
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { merging } from './merge-fixture.js'

it.concurrent('keeps to the merges of the day, also when it starts again', async () => {
  const f = await merging([QUEUE[0], QUEUE[1]], '--merges', '1')
  await f.pass(0)
  await f.pass(0)
  const third = await f.pass(0)
  expect(f.asked()).toHaveLength(1)
  expect(third.factory.notes.join(' ')).toContain('the policy merges 1 a day, and goes on at')
  expect(f.sent()).toHaveLength(0)
}, 60_000)

it.concurrent('leaves to the person what the host refuses', async () => {
  const f = await merging()
  f.host({ merging: { refuse: 'Repository rule violations found (HTTP 405)' } })
  await f.pass()
  await f.pass()
  expect(f.asked()).toHaveLength(1)
  expect(f.stopped()).toContain('Repository rule violations found')
  expect(f.sent()).toHaveLength(1)
}, 60_000)
