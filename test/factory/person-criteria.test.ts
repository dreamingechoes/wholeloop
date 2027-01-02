// What only the person can see stops an item once its review passed, and the watch goes on by itself
// after they said how it is.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { checkoutPath } from '../../src/workspace/paths.js'
import { told } from '../review/angles-fixture.js'
import { watchFixture } from './watch-fixture.js'

const [first] = QUEUE
const ABOVE = 'The box is above the list — checked by the person'
const STAYS = 'The view stays — checked by the person, on a phone'

async function parked(
  ...actions: ((f: ReturnType<typeof watchFixture>, slug: string) => unknown)[]
) {
  const f = watchFixture()
  const item = { ...first, body: `${first.body}- [ ] ${ABOVE}\n- [ ] ${STAYS}\n` }
  await configureFactory(f, [item] as never)
  // Nobody wrote how often this repository stops, so the default needs an approval of the result.
  const path = join(f.project, '.wholeloop', 'config.json')
  const { approvals: _approvals, ...config } = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, JSON.stringify(config))
  f.saveSetup()
  await f.notifier()
  for (const [key, value] of [
    ['review-model', 'fixture/reader'],
    ['review-minimum', '10'],
    ['review-angles', 'correctness'],
  ] as const)
    await f.scripted('config', 'set', key, value, '--user')
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--review',
      'angles',
      '--points',
      'spec,result',
      '--until',
      'draft',
    ],
    ...['--runs', '4', '--hours', '1,2'],
  )
  Object.assign(f.env, told({ correctness: { rounds: [[], []] } }))
  const slug = () => f.runFor(String(first.number)).slug
  const result = await f.watch([...actions.map((action) => () => action(f, slug())), f.stop], {
    args: ['--interval', '5'],
  })
  expect(result.code, result.text).toBe(0)
  return { f, slug: slug(), run: f.runFor(String(first.number)) }
}

it.concurrent('says what to look at, and goes on after the last confirmation', async () => {
  const { f, slug, run } = await parked(
    async (f, slug) => {
      const run = f.runFor(String(first.number))
      expect(run.headless?.stop).toMatchObject({
        reason: 'person',
        message:
          'Look at these, and say if each one is met: The box is above the list; The view stays',
        criteria: [{ criterion: ABOVE }, { criterion: STAYS }],
      })
      expect(run.commit).toBeFalsy()
      expect(f.sent()).toHaveLength(1)
      const shown = await f.scripted('status')
      expect(shown).toContain(`wl confirm ${slug} "${ABOVE}" --note "<what you saw>"`)
      await f.scripted('confirm', slug, ABOVE, '--note', 'It is there.')
      // One is left, so the run still waits, and only that one is shown.
      const left = await f.scripted('status')
      expect(left).toMatch(/^Waiting for your answer or decision/m)
      expect(left).toContain('Look at this, and say if it is met: The view stays')
      expect(left).not.toContain('The box is above')
    },
    async (f, slug) => {
      expect(f.runFor(String(first.number)).commit).toBeFalsy()
      await f.scripted('confirm', slug, STAYS, '--note', 'It stays.')
      expect(await f.scripted('status')).toContain('confirmed, goes on at the next pass')
    },
  )
  expect(run.phase, JSON.stringify(run.headless?.stop)).toBe('in review')
  expect(run.policyDecisions?.map(({ point }) => point)).toEqual(['spec', 'result'])
  expect(f.events(slug).some(({ type }) => type === 'factory.answered')).toBe(false)
  // Nobody is told again for what they already did.
  expect(f.sent()).toHaveLength(1)
})

it.concurrent('stops with the reason of a criterion that is not met', async () => {
  const { run } = await parked(
    (f, slug) => f.scripted('confirm', slug, ABOVE, '--not-met', '--note', 'It is below.'),
    () => {},
    async (f, slug) => {
      expect(
        f.runFor(String(first.number)).headless?.turns.filter(({ review }) => !review),
      ).toHaveLength(2)
      // Words do not turn what is not met into an approval, if the files are the same.
      await f.scripted('answer', slug, 'I approve the checked result.')
    },
  )
  expect(run.commit).toBeFalsy()
  expect(run.headless?.stop).toMatchObject({
    reason: 'person',
    message: 'The person said that this is not met: The box is above the list (It is below.).',
    next: expect.stringContaining('--reply'),
    criteria: [{ criterion: ABOVE, met: false }],
  })
  expect(run.headless?.turns.filter(({ review }) => !review)).toHaveLength(3)
})

it.concurrent('asks again when the files changed after the person saw them', async () => {
  const { run } = await parked(
    async (f, slug) => {
      const { worktree } = f.runFor(String(first.number))
      await f.scripted('confirm', slug, ABOVE, '--note', 'It is there.')
      appendFileSync(join(checkoutPath(f.project, worktree ?? ''), 'titles.js'), '// later\n')
      await f.scripted('confirm', slug, STAYS, '--note', 'It stays.')
      expect(
        f.runFor(String(first.number)).confirmations?.map(({ tree }) => Boolean(tree)),
      ).toEqual([true, false])
    },
    () => {},
  )
  expect(run.commit).toBeFalsy()
})
