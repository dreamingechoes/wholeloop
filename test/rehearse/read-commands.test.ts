// Checking read access runs a full rollout. Other trials competing for subprocesses hid its cost.
import { expect, it } from 'vitest'
import { EXPOSED, person } from './fixture.js'

it.concurrent('runs the commands that only read after a yes, and never the ones that change', async () => {
  const f = await person()
  const { code, report } = await f.rehearse([...EXPOSED, '--read'])
  expect(code).toBe(0)
  expect(f.marks()).toEqual(['read queue', 'read item', 'read search', 'read errors'])
  expect(report.reads?.map(({ point, detail }) => `${point}: ${detail}`)).toEqual([
    'tasks.queue: 2 tasks',
    'tasks.item: task T-1 is open',
    'flag.search: 10%',
    'metric.errors: 1%',
  ])
  expect(report.changes).toEqual([
    { point: 'flag.search', command: expect.stringContaining('change search 50 10') },
  ])
  expect(report.situations.map(({ id, passed }) => [id, passed])).toEqual([
    ['deployed', true],
    ['deployment-failed', true],
    ['steps', true],
    ['lowered', true],
    ['number-unread', true],
  ])
  expect(report.seconds).toBeLessThan(120)
})
