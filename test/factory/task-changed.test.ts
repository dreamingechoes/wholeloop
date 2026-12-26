// A task that changed while its work went on stops it before anything that others see (#665).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { granted, READY } from './held-ready-fixture.js'
import { STOPS } from './task-stops.js'

const [ITEM] = QUEUE

it('stops at the draft and at ready, says it once, and goes on when the person says so', async () => {
  const start = { ...ITEM, assignees: [] }
  const f = await granted([start], ...READY)
  const file = f.env.WL_SMOKE_TASKS as string
  const edit = (change: object | null) =>
    writeFileSync(file, JSON.stringify(change ? [{ ...start, ...change }] : []))
  const run = () => f.runFor(String(ITEM.number))
  const go = async (...args: string[]) =>
    await f.command(['run', run().slug, '--client', 'opencode', ...args, '--json'])
  const told = () => f.sent().filter((text) => JSON.stringify(text).includes('changed after'))

  await f.watch([() => {}, () => {}, f.stop], {
    args: ['--interval', '5'],
    during: () => edit({ state: 'CLOSED' }),
  })
  expect(run().headless?.stop).toMatchObject({ reason: 'person', step: 'pull request' })
  expect(run().headless?.stop?.message).toContain('It was closed. No pull request was opened.')
  expect(told()).toHaveLength(1)
  expect(await f.scripted('status')).toContain(`wl answer ${run().slug} "go on"`)
  for (const [change, message] of STOPS) {
    edit(change)
    await go()
    expect(run().headless?.stop?.message).toContain(message)
    expect(run().pr).toBeFalsy()
  }
  // With its checks passed, nothing else holds the draft back.
  f.host('pass')
  // Out of reach is not closed, so a person can look at the draft and read why.
  edit(null)
  await go()
  const body = () =>
    JSON.parse(readFileSync(join(`${f.env.WL_SMOKE_PR}.items`, `${run().pr?.number}.json`), 'utf8'))
      .body
  expect(body()).toContain(`**Task:** Its task ${ITEM.number} could not be read again.`)

  expect(run().headless?.stop).toMatchObject({ reason: 'endpoint', waiting: true })
  for (const [change, message] of STOPS) {
    edit(change)
    await go()
    expect(run().headless?.stop?.message).toContain(`${message} Its pull request stays a draft.`)
    expect(run().ready).toBeFalsy()
  }
  // The same stop in another watch is not told again. Only its own words let it through.
  await f.watch([() => {}, f.stop], { args: ['--interval', '5'] })
  const before = told().length
  await f.watch([() => {}, f.stop], { args: ['--interval', '5'] })
  expect(told()).toHaveLength(before)
  expect((await f.command(['answer', run().slug, 'no, wait'])).code).toBe(3)
  await f.scripted('answer', run().slug, 'Go on.')
  expect(await f.scripted('status')).toContain('goes on at the next pass')
  await f.watch([() => {}, f.stop], { args: ['--interval', '5'] })
  expect(run().ready).toBeTruthy()
  expect(run().taskNote).toContain('went on with the work as it is, although its task changed.')
  expect(told()).toHaveLength(before)
}, 60_000)
