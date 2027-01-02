// The task is read at the very moment of the merge, so what was closed since the last pass is not merged (#665).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { MERGE, merging } from './merge-fixture.js'
import { STOPS } from './task-stops.js'

const [ITEM] = QUEUE
const GRANT = [
  'policy',
  'grant',
  '--without-walls',
  '--review',
  'angles',
  '--runs',
  '4',
  '--hours',
  '1,2',
]
const PATHS = ['--paths', 'titles.js,titles.test.js']

/** A change that only waits for its merge, and a task that the case edits. */
async function waiting() {
  const start = { ...ITEM, assignees: [] }
  const f = await merging([start])
  const edit = (change: object | null) =>
    writeFileSync(
      f.env.WL_SMOKE_TASKS as string,
      JSON.stringify(change ? [{ ...start, ...change }] : []),
    )
  await f.pass()
  expect(f.run().ready).toBeTruthy()
  expect(f.asked()).toEqual([])
  return { ...f, edit }
}

it.concurrent('merges nothing whose task changed, and merges it once the person goes on', async () => {
  const f = await waiting()
  for (const [change, message] of STOPS) {
    f.edit(change)
    await f.pass()
    expect(f.stopped()).toContain(message)
  }
  // It cannot be read now, so the change waits and the person is not asked.
  const last = f.stopped()
  f.edit(null)
  const { factory } = await f.pass()
  expect(factory.notes.join(' ')).toContain(`its task ${ITEM.number} could not be read again`)
  expect(f.stopped()).toBe(last)
  f.edit({ state: 'CLOSED' })
  await f.watch([() => {}, f.stop], { args: ['--interval', '5'] })
  const told = f.sent().length
  await f.watch([() => {}, f.stop], { args: ['--interval', '5'] })
  expect(f.sent()).toHaveLength(told)
  expect(f.asked()).toEqual([])
  await f.scripted('answer', f.run().slug, 'go on')
  await f.pass()
  expect(f.asked()).toHaveLength(1)
})

it.concurrent('merges a card that left the queue, and not without a way to read it', async () => {
  const f = await waiting()
  const file = join(f.project, '.wholeloop', 'config.json')
  const whole = readFileSync(file, 'utf8')
  const { 'tasks.item': _item, ...rest } = JSON.parse(whole).bindings
  writeFileSync(file, JSON.stringify({ ...JSON.parse(whole), bindings: rest }))
  expect(await f.scripted(...GRANT, ...PATHS, ...MERGE)).toContain('nothing reads one task here')
  // The queue has only what carries its label, as when a card moves to another column.
  f.edit({ labels: [] })
  await f.pass()
  expect(f.stopped()).toContain('is not in the queue now')
  expect(f.asked()).toEqual([])
  // The command is back, but this grant never saw it.
  writeFileSync(file, whole)
  await f.pass()
  expect(f.asked()).toEqual([])
  expect(await f.scripted(...GRANT, ...PATHS, ...MERGE)).toContain('its task still open')
  f.edit({ labels: [], body: `People paste titles.\n\n${ITEM.body}` })
  const { factory } = await f.pass()
  expect(factory.notes.join(' ')).toContain('The text of its task changed after it was taken.')
  expect(f.asked()).toHaveLength(1)
})
