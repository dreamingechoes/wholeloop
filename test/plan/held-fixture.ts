// A plan that needs a minimum before its approval, and the text that each case reviews.
import { writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect } from 'vitest'
import { specPath } from '../../src/workspace/paths.js'
import { SPEC } from '../helpers/flow.js'
import { repeatFixture } from '../helpers/temp.js'
import { heard, told } from '../review/angles-fixture.js'
import { fixture } from '../run/headless-fixture.js'
import { eventsOf, type Fixture } from '../run/recovery-fixture.js'

export const FOUND = {
  ...{ level: 'serious', file: 'spec.md', line: 12 },
  note: 'The goal says every space and the criterion only looks at two.',
}
export const slug = 'collapse-title-spaces'
export const YES = ['confirmed', 'It says so.']
export const NO = ['refuted', 'The text says it now.']
export const folders = (f: Fixture) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin]
export const set = (f: Fixture, key: string, value: string) =>
  f.invoke(['config', 'set', key, value, '--user'])
export const finds = (found: object, ...verdictRounds: string[][]) =>
  told({ criteria: { rounds: [[found], []] }, 'criteria/refute': { verdictRounds } })

/** A plan needs 10 from two angles before its approval. */
export const gated = repeatFixture(async () => {
  const f = await fixture()
  await set(f, 'plan-minimum', '10')
  await set(f, 'plan-angles', 'criteria,scope')
  await set(f, 'review-model', 'fixture/reader')
  writeFileSync(f.log, '')
  return f
}, folders)

export const write = (f: Fixture, text = SPEC) => {
  writeFileSync(specPath(f.root, slug), text.replace(/^slug: .*$/m, `slug: ${slug}`))
  return f.invoke(['plan', 'check', slug])
}
export const started = async (f: Fixture, text?: string) => {
  const { code, result } = await f.invoke([
    'plan',
    'start',
    slug,
    'Collapse spaces',
    '--type',
    'fix',
  ])
  expect(code, JSON.stringify(result)).toBe(0)
  return write(f, text)
}
export const approve = (f: Fixture, ...more: string[]) =>
  f.invoke(['plan', 'approve', slug, ...more])
export const REVIEW = ['plan', 'review', slug]
export const rounds = (f: Fixture) =>
  eventsOf(f).flatMap((event) => (event.type === 'plan.reviewed' ? [event.result] : []))
export const corrections = (f: Fixture) => heard(f).filter(({ corrects }) => corrects)
