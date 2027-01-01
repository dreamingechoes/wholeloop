// A plan ready to build under a policy that asks for reserved checks, for the files that test them (#684).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'
import { git } from '../../src/shared/git.js'
import { repeatFixture } from '../helpers/temp.js'
import { told } from '../review/angles-fixture.js'
import { fixture, idea } from './headless-fixture.js'
import { folders, minimum } from './held-fixture.js'
import { APPROVE, type Fixture, grant, only } from './recovery-fixture.js'
import { type Answers, answers } from './reserve-fixture.js'

/** A plan that the person approved, and a review by angles that lets a policy decide alone. */
export const planned = repeatFixture(async () => {
  const f = await fixture()
  // Nobody wrote how often this repository stops, so the default asks for the result.
  const path = join(f.root, '.wholeloop', 'config.json')
  const { approvals: _approvals, ...config } = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, JSON.stringify(config))
  git(f.root, ['commit', '-qam', 'chore: leave the approvals open'])
  git(f.root, ['push', '-q', 'origin', 'HEAD'])
  await grant(f, 'planned')
  await f.invoke(idea)
  await f.invoke(['run', only(f).slug, '--reply', APPROVE])
  await minimum(f)
  await f.invoke(['config', 'set', 'reserve-model', 'fixture/other', '--user'])
  return { f }
}, folders)
export const POINTS = [
  '--points',
  'result',
  '--review',
  'angles',
  '--attempts',
  '3',
  '--hours',
  '1',
]
export async function granted(more = ['--reserved'], model?: string) {
  const { f } = await planned()
  if (model) await f.invoke(['config', 'set', 'reserve-model', model, '--user'])
  await grant(f, 'built', ...POINTS, ...more)
  return f
}
export const run = (f: Fixture, given: Answers = {}, env: NodeJS.ProcessEnv = {}) =>
  f.invoke(['run', only(f).slug], { ...told({}), ...answers(given), ...env })
export const built = async (f: Fixture, given: Answers) => {
  const { code, result } = await run(f, given)
  expect(code, JSON.stringify(result.stop)).toBe(0)
}
export const turnsOf = (f: Fixture) => only(f).headless?.turns ?? []
