// One merge leaves the others behind main, and each of them goes on from what was merged (#646).
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { run as cli } from '../../src/cli/run.js'
import type { Io } from '../../src/shared/io.js'
import { memoryIo } from '../helpers/io.js'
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
})

it.concurrent.each([
  ['goes on with a change that it was bringing up to date when it was cut', true],
  ['leaves with a person the change that they are bringing up to date', false],
])('%s', async (_, unattended) => {
  const f = await merging()
  await f.pass()
  f.others('NOTES.md', 'Notes.\n')
  const io = { ...memoryIo(f.project, f.env), ...(unattended ? { unattended } : {}) }
  expect(await cli(['build', 'start', f.run().slug, '--update'], io as Io)).toBe(0)
  expect(f.run()).toMatchObject({ phase: 'building', updates: 1 })
  await f.pass()
  expect(f.run()).toMatchObject({ phase: unattended ? 'in review' : 'building', updates: 1 })
  await f.pass()
  expect(f.asked()).toHaveLength(unattended ? 1 : 0)
})

it.concurrent('leaves a change that conflicts with the one merged before it', async () => {
  const f = await merging([QUEUE[0], QUEUE[1]])
  for (let pass = 0; pass < 4; pass += 1) await f.pass()
  expect(f.asked()).toHaveLength(1)
  const left = ['31', '32'].filter((item) => !f.run(item).policyMerge)
  expect(left).toHaveLength(1)
  expect(f.stopped(left[0])).toContain('It conflicts with main.')
  expect(f.sent()).toHaveLength(1)
})
