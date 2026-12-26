// A trial has the settings of the person (#688), and they decide in it what they decide in their project.
import { expect, it } from 'vitest'
import type { Policy } from '../../src/policy/policy.js'
import { everything, NO_LATER, play } from './play.js'

const draft: Partial<Policy> = { ...NO_LATER, until: 'draft', points: ['spec', 'result'] }

it.concurrent('waits for the person when nobody reviews by angles', async () => {
  const grant = everything({ ...draft, review: undefined })
  expect(await play('whole', grant, { person: {} })).toMatchObject({
    passed: true,
    happened: 'built, and the commit waits for you',
  })
})

it.concurrent('reviews the plan, writes reserved checks and reads the angles of the team', async () => {
  const grant = everything({
    ...draft,
    review: { by: 'angles', minimum: 9, angles: [{ angle: 'words', minimum: 9 }] },
    reserved: { for: ['easy', 'normal', 'hard'] },
  })
  const question = '---\nname: words\nabout: Says it plainly\n---\nIs every text plain?'
  expect(
    await play('whole', grant, {
      shared: { 'review-angles': 'words', 'review-minimum': 9 },
      person: { 'plan-minimum': 9, 'plan-angles': 'scope' },
      angles: { '.wholeloop/angles/review/words.md': question },
    }),
  ).toMatchObject({ passed: true, happened: 'one draft' })
})

it.concurrent('says in the words of wl why a task was not taken', async () => {
  const person = { 'review-minimum': 8, 'review-angles': 'correctness,unknown' }
  const found = await play('whole', everything(draft), { person })
  expect(found).toMatchObject({ passed: false, leave: 'result' })
  expect(found.happened).toContain('There is no angle named unknown.')
})

it.concurrent.each(['less-than-asked', 'closed', 'revoked'])(
  'does not take work that never started for work that stopped: %s',
  async (id) => {
    const person = { 'plan-minimum': 8, 'plan-angles': 'unknown', 'review-minimum': 8 }
    expect(await play(id, everything(draft), { person })).toMatchObject({
      passed: false,
      happened: expect.stringContaining('There is no angle named unknown.'),
    })
  },
)
