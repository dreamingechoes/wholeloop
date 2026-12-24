// A build with a minimum before its review, after a first round that found something, and out of rounds.
import { writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { RunEvent } from '../../src/state/events.js'
import { repeatFixture } from '../helpers/temp.js'
import { heard, told } from '../review/angles-fixture.js'
import { eventsOf, type Fixture, grant } from './recovery-fixture.js'
import { ready } from './review-fixture.js'

export const folders = ({ f }: { f: Fixture }) => [
  f.root,
  f.remote,
  f.store,
  dirname(f.log),
  f.gh.bin,
]
export const minimum = async (f: Fixture) => {
  await f.invoke(['config', 'set', 'run-review', 'off', '--user'])
  await f.invoke(['config', 'set', 'review-model', 'fixture/reader', '--user'])
  await f.invoke(['config', 'set', 'review-minimum', '10', '--user'])
  await f.invoke(['config', 'set', 'review-angles', 'correctness,tests', '--user'])
  writeFileSync(f.log, '')
}
/** An approved spec whose build has to reach 10. */
export const held = repeatFixture(async () => {
  const { f, slug } = await ready()
  await minimum(f)
  return { f, slug }
}, folders)

export const FOUND = {
  level: 'serious',
  file: 'titles.js',
  line: 1,
  note: 'A tab is not a space here.',
}
export const rounds = (f: Fixture) =>
  eventsOf(f).flatMap((event) => (event.type === 'build.reviewed' ? [event.result] : []))
export const order = (f: Fixture, ...types: RunEvent['type'][]) =>
  eventsOf(f).flatMap(({ type }) => (types.includes(type) ? [type] : []))
export const commits = (f: Fixture) =>
  eventsOf(f).filter(({ type }) => type === 'build.committed').length
export const corrections = (f: Fixture) => heard(f).filter(({ corrects }) => corrects)
/** Finds one problem first, and the second reviewer says whether each round solved it. */
export const finds = (...solved: boolean[]) => {
  const verdicts = solved.map((one) => (one ? ['refuted', 'It is gone.'] : ['confirmed', 'Yes.']))
  return told({
    correctness: { rounds: [[FOUND], []] },
    'correctness/refute': { verdictRounds: [['confirmed', 'It happens.'], ...verdicts] },
  })
}
/** The same build after its first round, which found one problem. The policy allows no more attempts. */
export const found = repeatFixture(async () => {
  const { f, slug } = await held()
  await grant(f, 'draft', '--points', 'spec', '--attempts', '1', '--hours', '1')
  const { result } = await f.invoke(['run', slug], finds())
  return { f, slug, stop: result.stop }
}, folders)
export const more = (f: Fixture, ...extra: string[]) =>
  grant(f, 'draft', '--points', 'spec', '--attempts', '5', '--hours', '1', ...extra)
/** A build that has used its only round. */
export const spent = repeatFixture(async () => {
  const { f, slug } = await held()
  await f.invoke(['config', 'set', 'review-rounds', '1', '--user'])
  const { result } = await f.invoke(['run', slug], finds())
  return { f, slug, stop: result.stop }
}, folders)
