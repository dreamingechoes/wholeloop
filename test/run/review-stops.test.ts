// A review that cannot say what it found stops its run, and never touches the commit.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { activePolicy } from '../../src/policy/policy.js'
import { stepLimits } from '../../src/run/guard.js'
import { readReviews } from '../../src/state/reviews.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { committed, ofReview, stateOf, turns } from './review-fixture.js'

describe('a review that goes wrong', () => {
  it('stops at a refused command, and the commit stays', async () => {
    const { f, slug } = await committed()
    const { result } = await f.invoke(['run', slug], {
      WHOLELOOP_TEST_RUN_REVIEW_CALLS: JSON.stringify([['pr', slug]]),
    })
    expect(result.stop).toMatchObject({
      reason: 'refused',
      review: true,
      message: expect.stringContaining('outside the recorded headless step'),
    })
    expect(stateOf(f, slug)).toMatchObject({ phase: 'committed', pr: null })
    // The same turn, seen from inside, for every other command that would act on the build.
    const { id, worktree, buildCommits } = stateOf(f, slug)
    const policy = activePolicy(f.store, f.root)
    const review = readReviews(f.store, f.root)[0]?.id ?? ''
    const inside = async (...args: string[]) => {
      appendEvent(f.store, id, f.root, {
        type: 'headless.started',
        client: 'opencode',
        model: null,
      })
      appendEvent(f.store, id, f.root, {
        type: 'headless.turn-started',
        step: 'build',
        review,
        reserved: { tokens: 10, seconds: 10 },
      })
      const io = memoryIo(join(f.root, worktree ?? ''), {
        ...f.environment(),
        ...stepLimits(id, 'review', policy),
      })
      return { code: await run(args, io), text: io.stderr.join(' ') }
    }
    for (const args of [
      ['build', 'commit', slug, '--message', 'fix: x'],
      ['build', 'start', slug],
      ['build', 'answer', slug, '1', 'No.'],
      ['check', '--for', slug],
      ['policy', 'review', slug],
      ['review', 'start', slug],
      ['review', 'finding', 'review-other', '--file', 'titles.js', '--line', '1', '--note', 'x'],
      ['review', 'finish', review, '--post'],
    ])
      expect(await inside(...args), args.join(' ')).toMatchObject({
        code: 3,
        text: expect.stringContaining('outside the recorded headless step'),
      })
    expect(await inside('review', 'finish', review)).toMatchObject({ code: 0 })
    expect(stateOf(f, slug)).toMatchObject({ phase: 'committed', pr: null, buildCommits })
  })

  it.each([
    [['plan', 'show', '<id>'], 'wl plan has no'],
    [['review', 'finsh', '<id>'], 'Did you mean finish?'],
    [['build', 'push', '<id>', '--force'], 'wl build has no'],
    [['config', 'show', '--all'], 'review-minimum'],
    [['guides'], 'comes with wl'],
  ])('goes on after a command that does not exist or only reads: %j', async (call, told) => {
    const { f, slug } = await committed()
    const { result } = await f.invoke(['run', slug], {
      WHOLELOOP_TEST_RUN_REVIEW_CALLS: JSON.stringify([call]),
    })
    expect(result.endpoint).toBe('draft')
    expect(readFileSync(f.log, 'utf8')).toContain(told)
    expect(readRun(f.store, result.run).map(({ type }) => type)).not.toContain('headless.refused')
  })

  it('may correct a finding that names no line of the change', async () => {
    const { f, slug } = await committed()
    const { result } = await f.invoke(['run', slug], {
      WHOLELOOP_TEST_RUN_REVIEW_CALLS: JSON.stringify([
        ['review', 'finding', '<id>', '--file', 'README.md', '--line', '1', '--note', 'x'],
      ]),
    })
    expect(result.endpoint).toBe('draft')
    expect(readFileSync(f.log, 'utf8')).toContain('use a line of one of these files: ')
  })

  it('stops when it changes a file', async () => {
    const { f, slug } = await committed()
    const { result } = await f.invoke(['run', slug], { WHOLELOOP_TEST_RUN_REVIEW_EDITS: '1' })
    expect(result.stop).toMatchObject({
      reason: 'refused',
      message: expect.stringContaining('It changed files in the checkout.'),
    })
    expect(stateOf(f, slug).pr).toBeNull()
  })

  it('gets one corrected turn to finish, then stops, and only the review is repeated', async () => {
    const { f, slug } = await committed()
    const once = await f.invoke(['run', slug], { WHOLELOOP_TEST_RUN_REVIEW_IDLE: '1' })
    expect(once.result.stop).toEqual({
      reason: 'refused',
      step: 'build',
      review: true,
      message:
        'The build is committed, but its review did not finish. The turn ended without recording it.',
      next: `Run wl run ${slug} to review it again, or go on without a review after wl config set run-review off.`,
    })
    expect(ofReview(f)).toHaveLength(2)
    expect(ofReview(f)[1]?.prompt).toContain('The review has to be recorded')
    const { commit } = stateOf(f, slug)
    const { result } = await f.invoke(['run', slug])
    expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
    expect(stateOf(f, slug)).toMatchObject({ commit, buildCommits: [commit] })
    expect(turns(f).filter(({ step }) => step === 'build')).toHaveLength(1)
    expect(readReviews(f.store, f.root)).toHaveLength(1)
  })

  it('can be turned off to go on without it', async () => {
    const { f, slug } = await committed()
    await f.invoke(['run', slug], { WHOLELOOP_TEST_RUN_REVIEW_IDLE: '1' })
    await f.invoke(['config', 'set', 'run-review', 'off', '--user'])
    const { result } = await f.invoke(['run', slug])
    expect(result.endpoint).toBe('draft')
    expect(result).not.toHaveProperty('review')
  })
})
