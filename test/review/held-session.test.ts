// The same rounds when a person goes command by command: what each one says, refuses and records.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { titleTests } from '../helpers/flow.js'
import { repeatFixture } from '../helpers/temp.js'
import { eventsOf, type Fixture } from '../run/recovery-fixture.js'
import { ready, stateOf } from '../run/review-fixture.js'
import { asked, heard, told } from './angles-fixture.js'

const COLLAPSED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"
const FOUND = { level: 'serious', file: 'titles.js', line: 1, note: 'A tab is not a space here.' }
const folder = (f: Fixture, slug: string) => {
  const { worktree } = stateOf(f, slug)
  return worktree ? join(f.root, worktree) : f.root
}
const write = (f: Fixture, slug: string, more = '') => {
  writeFileSync(join(folder(f, slug), 'titles.js'), `${COLLAPSED}${more}`)
  writeFileSync(
    join(folder(f, slug), 'titles.test.js'),
    titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
  )
}
const set = (f: Fixture, key: string, value: string) =>
  f.invoke(['config', 'set', key, value, '--user'])

/** A build with a minimum of 10 whose checks passed, and nothing reviewed yet. */
const checked = repeatFixture(
  async () => {
    const { f, slug } = await ready()
    await set(f, 'review-minimum', '10')
    await set(f, 'review-angles', 'correctness,tests')
    await f.invoke(['build', 'start', slug])
    write(f, slug)
    await f.invoke(['check', '--for', slug])
    writeFileSync(f.log, '')
    return { f, slug }
  },
  ({ f }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)
const commit = (f: Fixture, slug: string) =>
  f.invoke(['build', 'commit', slug, '--message', 'fix(titles): collapse spaces'])
const finds = (...verdictRounds: string[][]) =>
  told({ correctness: { rounds: [[FOUND], []] }, 'correctness/refute': { verdictRounds } })
const YES = ['confirmed', 'It happens.']
const NO = ['refuted', 'It is gone.']

it('commits only the files that a review let through', async () => {
  const { f, slug } = await checked()
  const review = ['review', 'run', slug]
  const early = await commit(f, slug)
  expect(early).toMatchObject({ code: 3, result: { next: `wl review run ${slug}` } })
  expect((await f.invoke(['build', 'finish', slug])).result.review).toMatchObject({
    ...{ standing: 'review', minimum: 10, rounds: 3, round: 0 },
  })

  const first = await f.invoke(review, finds(YES, NO))
  expect(first).toMatchObject({ code: 1, result: { standing: 'correct', gate: { used: 1 } } })
  expect(first.err).toContain(`Reviewing ${slug}, round 1 of 3, minimum 10: 2 of 2 angles`)
  const refused = await commit(f, slug)
  expect(refused.code).toBe(3)
  expect(refused.result.next).toContain(`wl build answer ${slug} <number>`)
  // Asked again without a change, it says the same and starts nobody.
  const turns = asked(f).length
  expect((await f.invoke(review, finds(YES, NO))).code).toBe(1)
  expect(asked(f)).toHaveLength(turns)
  const shown = await f.text(['build', 'finish', slug])
  expect(shown).toContain(`Review of ${slug}, round 1 of 3 (minimum 10, set by you)`)
  expect(shown).toContain('1. serious, correctness: titles.js:1')

  write(f, slug, '// corrected\n')
  // Its checks come first, because the review counts for the files that passed them.
  const unchecked = await f.invoke(review, finds(YES, NO))
  expect(unchecked.code).toBe(3)
  expect(unchecked.result.next).toContain(`wl check --for ${slug}`)
  await f.invoke(['check', '--for', slug])
  const second = await f.invoke(review, finds(YES, NO))
  expect(second, second.err).toMatchObject({ code: 0, result: { standing: 'passed' } })
  // One more line after it needs its checks and its review again.
  write(f, slug, '// corrected again\n')
  expect((await commit(f, slug)).code).not.toBe(0)
  await f.invoke(['check', '--for', slug])
  expect((await commit(f, slug)).result.next).toBe(`wl review run ${slug}`)
  write(f, slug, '// corrected\n')
  await f.invoke(['check', '--for', slug])
  const third = await f.invoke(review, finds(YES, NO))
  expect(third.code, third.err).toBe(0)
  expect(await commit(f, slug)).toMatchObject({ code: 0 })
  expect(stateOf(f, slug).committedTree).toBe(stateOf(f, slug).gate?.reviews.at(-1)?.tree)
  const { models } = (await f.invoke(['cost', slug])).result
  expect(models.find(({ review }: { review?: true }) => review)).toMatchObject({
    turns: asked(f).length,
  })
})

it('stops with three choices, and lets only a person accept what is open', async () => {
  const { f, slug } = await checked()
  await f.invoke(['review', 'run', slug], finds(YES))
  await f.invoke(['build', 'answer', slug, '1', 'I like it.'])
  const stopped = await f.invoke(['review', 'run', slug], finds(YES))
  expect(stopped).toMatchObject({ code: 1, result: { standing: 'stopped' } })
  const choices = stopped.result.next.split('\n')
  expect(choices).toHaveLength(3)
  const less = await f.invoke(['build', 'start', slug, '--review-rounds', '2'])
  expect(less).toMatchObject({ code: 3 })
  const accept = ['review', 'accept', slug, '--note', 'Nobody types a tab here.']
  const step = { WHOLELOOP_HEADLESS: stateOf(f, slug).id, WHOLELOOP_HEADLESS_STEP: 'build' }
  expect((await f.invoke(accept, step)).code).toBe(3)
  expect((await f.invoke(accept.slice(0, 3))).code).toBe(2)
  expect((await f.invoke(accept)).code).toBe(0)
  expect(eventsOf(f).at(-1)).toMatchObject({
    type: 'review.accepted',
    accepted: { note: 'Nobody types a tab here.' },
  })
  expect(await commit(f, slug)).toMatchObject({ code: 0 })
  // It was for those files only.
  expect((await f.invoke(accept)).code).toBe(3)
})

it('reviews again what a base merge or a follow-up changed', async () => {
  const { f, slug } = await checked()
  await f.invoke(['review', 'run', slug])
  await commit(f, slug)
  const before = asked(f).length
  // The base moves in a file of its own, so what was reviewed is still the whole change.
  const other = git(f.root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
  git(f.root, ['switch', '-q', 'main'])
  writeFileSync(join(f.root, 'other.js'), 'module.exports = 1\n')
  git(f.root, ['add', 'other.js'])
  git(f.root, ['commit', '-qm', 'feat: something else'])
  git(f.root, ['push', '-q', 'origin', 'main'])
  if (other !== 'main') git(f.root, ['switch', '-q', other])
  const update = await f.invoke(['build', 'start', slug, '--update'])
  expect(update.code, update.err).toBe(0)
  await f.invoke(['check', '--for', slug])
  const same = await commit(f, slug)
  expect(same.code, JSON.stringify(same.result)).toBe(0)
  expect(asked(f)).toHaveLength(before)

  await f.invoke(['build', 'start', slug])
  write(f, slug, '// asked for in the pull request\n')
  await f.invoke(['check', '--for', slug])
  expect((await commit(f, slug)).result.next).toBe(`wl review run ${slug}`)
  const again = await f.invoke(['review', 'run', slug])
  expect(again, again.err).toMatchObject({ code: 0, result: { gate: { used: 0 } } })
  // The angles had passed, so they read only what is new.
  expect(
    heard(f)
      .filter(({ angle }) => angle)
      .slice(before)
      .every(({ prompt }) => prompt.includes('has only what is different since then')),
  ).toBe(true)
  expect(await commit(f, slug)).toMatchObject({ code: 0 })
})

it('asks for nothing when nobody set a minimum', async () => {
  const { f, slug } = await ready()
  await f.invoke(['build', 'start', slug])
  write(f, slug)
  await f.invoke(['check', '--for', slug])
  // A minimum that arrives later is for the next build.
  await set(f, 'review-minimum', '10')
  const finish = await f.invoke(['build', 'finish', slug])
  expect(finish.result.review).toBeUndefined()
  const rounds = await f.invoke(['build', 'start', slug, '--review-rounds', '5'])
  expect(rounds.code).toBe(3)
  expect(await commit(f, slug)).toMatchObject({ code: 0 })
  expect(eventsOf(f).some(({ type }) => type === 'build.reviewed')).toBe(false)
})

it('takes the minimum away with none, and says no to what is not a score', async () => {
  const { f, slug } = await ready()
  expect((await set(f, 'review-minimum', '11')).code).not.toBe(0)
  expect((await set(f, 'review-rounds', '0')).code).not.toBe(0)
  await set(f, 'review-minimum', '10')
  await set(f, 'review-minimum', 'none')
  await f.invoke(['build', 'start', slug])
  expect(stateOf(f, slug).gate).toBeUndefined()
})
