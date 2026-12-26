// New work starts from what the policy merged, whatever the person has checked out (#646).
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { merging } from './merge-fixture.js'

it.concurrent('starts the next change from what was merged, without moving the branch of the person', async () => {
  const f = await merging()
  const mine = f.git('rev-parse', 'main')
  await f.pass()
  await f.pass()
  const { commit } = f.run().policyMerge ?? {}
  writeFileSync(f.env.WL_SMOKE_TASKS ?? '', JSON.stringify([QUEUE[0], QUEUE[1]]))
  await f.pass()
  expect(f.run('32').headless?.stop).toMatchObject({ reason: 'endpoint' })
  expect(f.run('32').base).toBe(commit)
  await f.pass()
  expect(f.asked()).toHaveLength(2)
  expect(f.onMain('titles.js')).toMatch(/replace[\s\S]*Untitled|Untitled[\s\S]*replace/)
  expect(f.git('rev-parse', 'main')).toBe(mine)
}, 60_000)
