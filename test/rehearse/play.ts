// One situation of a trial, played for a grant that a test writes. The command plays all of them, which
// is more than a test of one of them needs.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Policy } from '../../src/policy/policy.js'
import { playOne } from '../../src/rehearse/run.js'
import type { Carried } from '../../src/rehearse/settings.js'
import { type Grant, type Point, SITUATIONS } from '../../src/rehearse/situations.js'
import { tempDir } from '../helpers/temp.js'

const AT = '2026-01-01T00:00:00.000Z'
const angles = ['correctness', 'tests'].map((angle) => ({ angle, minimum: 8 }))
/** The settings that a review by angles needs, as a person has them. */
const PERSON = { 'review-minimum': 8, 'review-angles': 'correctness,tests' }

/** A grant with everything that a grant can have. A case takes away what it is not about. */
export const everything = (over: Partial<Policy> = {}): Grant => {
  const policy: Policy = {
    ...{ id: 'policy-1', root: '/project', grantedAt: AT, changedAt: AT, expiresAt: AT },
    ...{ revoked: false, until: 'ready', integration: null, points: ['spec', 'result', 'ready'] },
    ...{ kinds: ['fix'], paths: ['src'], forbid: ['docs'], attempts: 3, maxDiff: 300, runs: 4 },
    tokens: { run: 24_000, day: 64_000 },
    seconds: { run: 3600, day: 14_400 },
    ...{ comment: true, queue: 'q', task: 't', move: 'm' },
    review: { by: 'angles', minimum: 8, angles },
    merge: { limit: 3, conditions: [] },
    release: { conditions: [] },
    expose: {
      flags: [{ flag: 'flag.search', limit: 50, read: 'read', change: 'set {percent} {from}' }],
      ...{ wait: 24, conditions: [] },
    },
    learn: { iterations: 2, followUps: true, conditions: [] },
    ...over,
  }
  const later = (['merge', 'release', 'expose', 'learn'] as const).filter((one) => policy[one])
  return { policy, points: [...policy.points, ...later] as Point[] }
}
/** What a grant that ends before the merge does not have. */
export const NO_LATER = {
  merge: undefined,
  release: undefined,
  expose: undefined,
  learn: undefined,
}

export async function play(
  id: string,
  grant = everything(),
  { cli = resolve('dist/wl.mjs'), ...carried }: Partial<Carried> & { cli?: string } = {},
) {
  const situation = SITUATIONS.find((one) => one.id === id)
  if (!situation) throw new Error(`There is no situation ${id}.`)
  const folder = join(tempDir(), id)
  mkdirSync(folder)
  return playOne(folder, situation, {
    ...{ grant, cli, env: process.env },
    carried: { shared: {}, person: PERSON, angles: {}, ...carried },
  })
}

/** A wl that forgets one thing. The place has to be there once, or the test would try a whole one. */
export function brokenWl(find: RegExp, instead: string): string {
  const text = readFileSync('dist/core.mjs', 'utf8')
  const found = text.match(new RegExp(find, 'g'))?.length ?? 0
  if (found !== 1) throw new Error(`${find} is ${found} times in dist/core.mjs.`)
  const folder = tempDir()
  writeFileSync(join(folder, 'core.mjs'), text.replace(find, instead))
  copyFileSync('dist/wl.mjs', join(folder, 'wl.mjs'))
  return join(folder, 'wl.mjs')
}
