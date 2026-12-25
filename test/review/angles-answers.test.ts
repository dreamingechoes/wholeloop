// What a review from several angles does without an answer, with another client and after it was killed.
import { once } from 'node:events'
import { rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_ANGLES } from '../../src/review/angles.js'
import { gitWorktrees } from '../../src/shared/git.js'
import { alive, controller, eventually } from '../helpers/crash.js'
import { asked, BRANCH, branch, FOUND, heard, lastReview, told } from './angles-fixture.js'

const run = ['review', 'run', BRANCH]
const _NAMES = DEFAULT_ANGLES.split(',')

describe('an angle without an answer', () => {
  it('is asked once more, and then leaves the review incomplete until it answers', async () => {
    const f = await branch()
    const angles = [...run, '--angles', 'security,tests']
    const plan = told({ tests: { silent: 2, findings: [FOUND] } })
    const first = await f.invoke(angles, plan)
    expect(first.code).toBe(1)
    expect(first.result.result).toMatchObject({
      state: 'incomplete',
      scores: [
        { angle: 'security', score: 10 },
        { angle: 'tests', score: null },
      ],
    })
    expect(asked(f)).toHaveLength(3)
    expect(
      heard(f)
        .filter(({ angle }) => angle === 'tests')
        .at(-1).prompt,
    ).toContain('An earlier reviewer ended without recording its answer.')
    expect(await f.text(['review', 'show', BRANCH])).toMatch(
      /tests +no answer\. It ended without recording its answer\./,
    )
    expect((await f.invoke(['review', 'finish', first.result.review.id])).code).toBe(3)
    // Only what is missing is asked again, in the same review.
    const second = await f.invoke(angles, plan)
    expect(second).toMatchObject({
      code: 0,
      result: { result: { scores: [{ score: 10 }, { angle: 'tests', score: 5 }] } },
    })
    expect(second.err).toContain('1 already answered')
    expect(second.result.review.id).toBe(first.result.review.id)
    expect(asked(f).slice(3)).toEqual(['tests', 'tests/refute'])
    // Once everything is answered, the same command only shows it.
    expect((await f.invoke(angles, plan)).code).toBe(0)
    expect(asked(f)).toHaveLength(5)
  })

  it('has no answer either while its findings lack the second look', async () => {
    const f = await branch()
    const { code } = await f.invoke(
      [...run, '--angles', 'tests'],
      told({ tests: { findings: [FOUND] }, 'tests/refute': { silent: 9 } }),
    )
    expect(code).toBe(1)
    expect(asked(f)).toEqual(['tests', 'tests/refute', 'tests/refute'])
    expect(lastReview(f).angles[0]).toMatchObject({ read: true, score: null })
  })

  it('says that it reached its limit of time', async () => {
    const f = await branch()
    await f.invoke([...run, '--angles', 'tests'], {
      ...told({ tests: { hangs: 9 } }),
      WHOLELOOP_REVIEW_MS: '900',
    })
    expect(lastReview(f).angles[0]?.turns.map(({ problem }) => problem)).toEqual([
      'It reached its limit of 1s.',
      'It reached its limit of 1s.',
    ])
  })
})

describe('the client of each angle', () => {
  it('can be another one, and is shown before it starts', async () => {
    const f = await branch()
    for (const [key, value] of [
      ['review.security.client', 'claude'],
      ['review.security.model', 'careful'],
      ['review-refute-model', 'fixture/other'],
    ])
      expect(
        (await f.invoke(['config', 'set', key as string, value as string, '--user'])).code,
      ).toBe(0)
    const { result, err } = await f.invoke(
      [...run, '--angles', 'security,tests'],
      told({ security: { findings: [FOUND] } }),
    )
    expect(err).toMatch(
      /security +claude careful\n +tests +opencode fixture\/local\n +second look +opencode fixture\/other/,
    )
    expect(result.review.angles).toMatchObject([
      {
        angle: 'security',
        turns: [
          { client: 'claude', model: 'careful', tokens: 6 },
          { client: 'opencode', model: 'fixture/other' },
        ],
      },
      { angle: 'tests', turns: [{ client: 'opencode', model: 'fixture/local' }] },
    ])
    const shown = await f.text(['config', 'show'])
    expect(shown).toContain(
      'Review, security: claude careful (review.security.client in your settings',
    )
    expect(shown).toMatch(
      /review\.security\.model +careful +\(your settings for every repository\)/,
    )
    const doctor = (await f.invoke(['config', 'show'])).result
    expect(doctor.reviewRefuter).toMatchObject({ client: 'opencode', model: 'fixture/other' })
    const cost = await f.invoke(['cost', '--by', 'angle'])
    expect(cost.result.angles).toMatchObject([
      { angle: 'security', client: 'claude', confirmed: 1, reviews: 1, tokens: 10 },
      { angle: 'tests', client: 'opencode', confirmed: 0, reviews: 1, tokens: 4 },
    ])
    expect(await f.text(['cost', '--by', 'angle'])).toContain('Too few to tell, it takes 5.')
    expect((await f.invoke(['cost'])).result.models).toContainEqual(
      expect.objectContaining({ client: 'claude', review: true, tokens: 6 }),
    )
  })

  it('stops the review before the first turn when it is not there', async () => {
    const f = await branch()
    rmSync(join(dirname(f.log), 'claude'))
    await f.invoke(['config', 'set', 'review.tests.client', 'claude', '--user'])
    const { code, result } = await f.invoke(run, { PATH: `${dirname(f.log)}:/usr/bin:/bin` })
    expect(code).toBe(3)
    expect(result.message).toBe(
      'The tests angle of the review needs claude, which is not on your PATH.',
    )
    expect(result.next).toContain('wl config set review.tests.client <id>')
    expect(asked(f)).toEqual([])
  })
})

it.each(['SIGKILL', 'SIGTERM'] as const)(
  'goes on after %s where the review was, and leaves no client at work',
  async (signal) => {
    const f = await branch()
    const angles = [...run, '--angles', 'security,tests']
    const plan = told({ tests: { hangs: 1, findings: [FOUND] } })
    const child = controller(angles, f.root, f.environment(plan))
    const exited = once(child, 'exit')
    const hung = () => heard(f).find(({ hung }) => hung)?.hung
    let during = ''
    try {
      await eventually(hung)
      await eventually(() => {
        const [security, tests] = lastReview(f).angles
        return security?.score === 10 && tests?.working?.session
      })
      during = await f.text(['status'])
    } finally {
      child.kill(signal)
      await exited
    }
    if (signal === 'SIGTERM') expect(alive(hung())).toBe(false)
    const { code, result } = await f.invoke(angles, plan)
    expect(code, JSON.stringify(result)).toBe(0)
    expect(alive(hung())).toBe(false)
    expect(result.result.scores).toEqual([
      { angle: 'security', score: 10 },
      { angle: 'tests', score: 5 },
    ])
    expect(asked(f).sort()).toEqual(['security', 'tests', 'tests', 'tests/refute'])
    // The checkout of a review at work belongs to somebody.
    expect(during).not.toContain('Leftover worktree')
    // What the lost turn spent is known, because its conversation was written down as it started.
    expect(result.review.angles[1].turns[0]).toMatchObject({
      tokens: 4,
      problem: 'The review was interrupted.',
    })
    expect(gitWorktrees(f.root)).toHaveLength(1)
  },
  20_000,
)
