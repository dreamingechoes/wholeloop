// A build another model is about to review, with what each turn was given.
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { findRun } from '../../src/state/runs.js'
import { repeatFixture } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, grant } from './recovery-fixture.js'

export const FINDING = { file: 'titles.js', line: 1, note: 'A tab is not a space here.' }
export const reviews = (...rounds: (typeof FINDING)[][]) => ({
  WHOLELOOP_TEST_RUN_REVIEW: JSON.stringify(rounds),
})
export type Fixture = Awaited<ReturnType<typeof fixture>>
export const logged = (f: Fixture, start: string) =>
  readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith(start))
    .map((line) => JSON.parse(line))
export const turns = (f: Fixture) =>
  logged(f, '{"step"') as { step: string; prompt: string; argv: string[]; config: string }[]
export const ofReview = (f: Fixture) => turns(f).filter(({ step }) => step === 'review')

const folders = ({ f }: { f: Fixture }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin]
const review = (f: Fixture, value: 'on' | 'off') =>
  f.invoke(['config', 'set', 'run-review', value, '--user'])
const toDraft = (f: Fixture) =>
  grant(f, 'draft', '--points', 'spec', '--attempts', '3', '--hours', '1')

/** A spec the person approved, with the review on, so the next turn is the first of the build. */
export const ready = repeatFixture(async () => {
  const f = await fixture()
  await grant(f, 'planned')
  await review(f, 'on')
  await f.invoke(['config', 'set', 'review-model', 'fixture/reader', '--user'])
  const { slug } = (await f.invoke(idea)).result
  await f.invoke(['run', slug, '--reply', APPROVE])
  await toDraft(f)
  return { f, slug }
}, folders)

/** The same run with its build committed, so the next turn is its review. */
export const committed = repeatFixture(async () => {
  const { f, slug } = await ready()
  await review(f, 'off')
  await grant(f, 'built', '--points', 'spec', '--attempts', '3', '--hours', '1')
  await f.invoke(['run', slug])
  await review(f, 'on')
  await toDraft(f)
  return { f, slug }
}, folders)
export const stateOf = (f: Fixture, slug: string) => {
  const run = findRun(f.store, f.root, slug)
  if (!run) throw new Error('No run was recorded.')
  return run
}
