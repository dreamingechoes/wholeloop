// Read and rewrite the record of a headless run, to leave it as a controller that died would.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect } from 'vitest'
import type { RunEvent } from '../../src/state/events.js'
import { listRuns } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { repeatFixture } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'

export type Fixture = Awaited<ReturnType<typeof fixture>>
export const APPROVE = 'I approve the spec as written.'
export const APPROVE_RESULT = 'I approve the checked result.'

export const only = (f: Fixture) => {
  const [run] = listRuns(f.store)
  if (!run) throw new Error('No run was recorded.')
  return run
}
export const file = (f: Fixture) => join(f.store, 'runs', only(f).id, 'events.jsonl')
export const eventsOf = (f: Fixture) => readRun(f.store, only(f).id)

/** Change the record to what a controller that died leaves behind. */
export function rewrite(f: Fixture, change: (events: RunEvent[]) => RunEvent[]) {
  const events = change(eventsOf(f))
  writeFileSync(file(f), events.map((event) => `${JSON.stringify(event)}\n`).join(''))
}

/** Forget an event and everything after it, as when the process died just before writing it. */
export const crashBefore = (f: Fixture, type: RunEvent['type']) =>
  rewrite(f, (events) => events.slice(0, events.map((event) => event.type).lastIndexOf(type)))

export const grant = async (f: Fixture, until: string, ...more: string[]) => {
  const { code, result } = await f.invoke([
    ...['policy', 'grant', '--until', until, ...more],
    ...(more.includes('--isolated') ? [] : ['--without-walls']),
  ])
  expect(code, JSON.stringify(result)).toBe(0)
}

/** Reach the endpoint with the person's approvals. The built run is reused between cases. */
const finish = (until: string, approvals?: string) =>
  repeatFixture(
    async () => {
      const f = await fixture(approvals)
      await grant(f, until)
      await f.invoke(idea)
      const { slug } = only(f)
      let last = await f.invoke(['run', slug, '--reply', APPROVE])
      if (approvals) last = await f.invoke(['run', slug, '--reply', APPROVE_RESULT])
      expect(last, JSON.stringify(last.result)).toMatchObject({ code: 0 })
      return { f, slug }
    },
    ({ f }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
  )
const built = finish('built')
const draft = finish('draft')
const approved = finish('built', 'spec-and-result')
export const finished = (until: 'built' | 'draft', approvals?: 'spec-and-result') =>
  approvals ? approved() : until === 'draft' ? draft() : built()
