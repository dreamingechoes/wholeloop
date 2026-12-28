// A model that asks for the next step has finished its own, and that must not cost the run (#750).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { fixture, idea } from './headless-fixture.js'

const asked = (log: string) =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"ahead"'))
    .map((line) => JSON.parse(line))

/** A run to a draft whose model asks for something else once a command has worked. */
async function after(command: string, next: string[]) {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--until', 'draft', '--preset', 'overnight'])
  const ahead = { WHOLELOOP_TEST_RUN_AHEAD: JSON.stringify({ [command]: next }) }
  const planned = await f.invoke(idea, ahead)
  const name = planned.result.slug
  const { result } = await f.invoke(
    ['run', name, '--reply', 'I approve the spec as written.'],
    ahead,
  )
  const events = readRun(f.store, findRun(f.store, f.root, name)?.id ?? '')
  return { result, events, asked: asked(f.log) }
}

it.each([
  ['the build, after the plan', 'plan approve', ['build', 'start', '<slug>']],
  ['the pull request, after the build', 'build commit', ['pr', '<slug>']],
])('goes on when the model asks for %s', async (_, command, next) => {
  const { result, events, asked } = await after(command, next)
  expect(asked).toMatchObject([{ status: 1, said: expect.stringContaining('end the turn here') }])
  expect(events.some(({ type }) => type === 'headless.refused')).toBe(false)
  expect(result, JSON.stringify(result.stop)).toMatchObject({ endpoint: 'draft' })
  // Its request did nothing: each step was made once, by the turn that wl started for it.
  for (const once of ['build.started', 'build.committed', 'pr.opened'])
    expect(events.filter(({ type }) => type === once).length, once).toBe(1)
})

it.each([
  ['skips the build', 'plan approve', ['pr', '<slug>']],
  ['names another run', 'plan approve', ['build', 'start', 'another-run']],
  ['wants to release', 'build commit', ['release', '<slug>']],
])('still stops a model that %s', async (_, command, next) => {
  const { result, asked } = await after(command, next)
  expect(asked).toMatchObject([{ status: 3 }])
  expect(result.stop).toMatchObject({ reason: 'refused' })
})
