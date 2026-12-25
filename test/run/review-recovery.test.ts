// A review that was cut short is repeated alone, and one without a client never starts.
import { symlinkSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { listRuns } from '../../src/state/runs.js'
import { alive, crashDuring } from '../helpers/crash.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'
import { crashBefore, eventsOf, grant } from './recovery-fixture.js'
import { FINDING, ofReview, ready, reviews, stateOf, turns } from './review-fixture.js'

describe('a controller killed around a review', () => {
  it('repeats only the review, and measures the one that was lost', async () => {
    const { f, slug } = await ready()
    const client = await crashDuring('none', ['run', slug], f.root, {
      ...f.environment(),
      WHOLELOOP_TEST_RUN_REVIEW_HANG: '1',
    })
    const { commit, headless } = stateOf(f, slug)
    expect(headless?.current).toMatchObject({ step: 'build', review: expect.any(String) })
    const { code, result } = await f.invoke(['run', slug])
    expect(code, JSON.stringify(result.stop)).toBe(0)
    expect(alive(client)).toBe(false)
    expect(result).toMatchObject({ endpoint: 'draft', review: { reviews: 1, open: [] } })
    expect(stateOf(f, slug).buildCommits).toEqual([commit])
    expect(turns(f).filter(({ step }) => step === 'build')).toHaveLength(1)
    const [lost, again] = result.turns.filter(({ review }: { review?: string }) => review)
    expect(lost).toMatchObject({ interrupted: true, model: 'fixture/reader' })
    expect(again.review).toBe(lost.review)
    expect(again.session.id).not.toBe(lost.session.id)
    expect(eventsOf(f)).toContainEqual(
      expect.objectContaining({
        type: 'headless.interrupted',
        found: expect.arrayContaining(['The review turn had no recorded end.']),
      }),
    )
  }, 20_000)

  it('takes up a review that was finished and not recorded', async () => {
    const { f, slug } = await ready()
    await grant(f, 'built', '--points', 'spec', '--attempts', '1', '--hours', '0.2')
    await f.invoke(['run', slug], reviews([FINDING]))
    crashBefore(f, 'headless.reviewed')
    const { result } = await f.invoke(['run', slug])
    expect(result.endpoint, JSON.stringify(result.stop)).toBe('built')
    expect(result.review).toMatchObject({ reviews: 1, open: [FINDING] })
    expect(ofReview(f)).toHaveLength(1)
  })
})

it('does not start a run whose review has no client, and shows what it would use', async () => {
  const f = await fixture()
  const bin = tempDir()
  symlinkSync(process.execPath, join(bin, 'node'))
  const PATH = [dirname(f.log), f.gh.bin, bin, '/usr/bin', '/bin'].join(delimiter)
  await grant(f, 'draft')
  const show = async () => {
    const io = memoryIo(f.root, f.environment())
    await run(['config', 'show'], io)
    return io.stdout.join('\n')
  }
  expect(await show()).not.toContain('Headless review')
  await f.invoke(['config', 'set', 'run-review', 'on'])
  expect(await show()).toMatch(
    /Headless review: opencode fixture\/local .+, the same model that builds\./,
  )
  expect((await f.invoke(['config', 'show'])).result.headlessReview).toMatchObject({
    client: 'opencode',
    sameAsBuild: true,
  })
  await f.invoke(['config', 'set', 'review-client', 'claude', '--user'])
  const refused = await f.invoke(idea, { PATH })
  expect(refused).toMatchObject({
    code: 3,
    result: {
      message: 'The review of the build needs claude, which is not on your PATH.',
      next: expect.stringContaining('wl config set review-client <id>'),
    },
  })
  expect(listRuns(f.store)).toEqual([])
  expect((await f.invoke(['doctor'], { PATH })).result.findings).toContainEqual(
    expect.objectContaining({ name: 'headless review', ok: false }),
  )
  // A policy that ends with the plan never needs the client of the review.
  await grant(f, 'planned')
  expect((await f.invoke(idea, { PATH })).result.stop).toMatchObject({ step: 'plan' })
})
