// The readers of a review work at the same time, each with an environment and a home of its own (#609).
import { dirname } from 'node:path'
import { expect, it } from 'vitest'
import { repeatFixture } from '../helpers/temp.js'
import { bind, left, PLACE, told } from './environment-fixture.js'
import { committed } from './review-fixture.js'

const reviewed = repeatFixture(
  async () => {
    const { f, slug } = await committed()
    await f.invoke(['config', 'set', 'run-review', 'angles', '--user'])
    await f.invoke(['config', 'set', 'review-angles', 'correctness,tests', '--user'])
    await bind(f)
    return { f, slug }
  },
  ({ f }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)

it('gives each angle a home that no other can read, and a checkout that it cannot change', async () => {
  const { f, slug } = await reviewed()
  const { code, result } = await f.invoke(['run', slug])
  expect(code, JSON.stringify(result.stop)).toBe(0)
  const own = result.turns.filter(({ angle }: { angle?: string }) => angle)
  expect(own).toHaveLength(2)
  for (const turn of own) expect(turn).toMatchObject({ tokens: 4, environment: PLACE })
  expect(result.review.scores.map(({ score }: { score: number }) => score)).toEqual([10, 10])
  const starts = told(f).filter(({ purpose }) => purpose === 'turn')
  expect(starts).toHaveLength(2)
  for (const { work, write, read } of starts) {
    expect(write).not.toContain(work)
    expect(read).toContain(work)
  }
  const homes = starts.flatMap(({ write }) => write.filter((path) => path.includes('/homes/')))
  expect(new Set(homes).size).toBe(2)
  expect(left(f)).toEqual([])
})
