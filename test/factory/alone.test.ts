// The person can grant that nobody answers the questions of a plan. The choices are in the draft, and
// no record says that the person took them.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, OPEN_QUESTION, QUEUE } from '../../measure/smoke/factory.js'
import { told } from '../review/angles-fixture.js'
import { isolatePath } from './fixture.js'
import { watchFixture } from './watch-fixture.js'

const [first] = QUEUE
const QUESTION = 'Which character should mark a shortened title?'
const CHOICE = `${QUESTION} An ellipsis, because every font has it.`
const ASKED = {
  ...{ level: 'important', file: 'spec.md', line: 4, asks: QUESTION },
  note: 'It does not say which character ends the title.',
}
/** The model asks this by itself. The task does not leave it open. */
const ASKING = { ...first, body: `Type: fix\n\nThis has a fixture question.\n\n${first.body}` }

async function watched(
  item: object,
  options: { minimum?: boolean; env?: object; questions?: string } = {},
) {
  const f = watchFixture()
  isolatePath(f)
  await configureFactory(f, [item] as never)
  await f.notifier()
  if (options.minimum)
    for (const [key, value] of [
      ['review-model', 'fixture/reader'],
      ['plan-minimum', '10'],
      ['plan-angles', 'criteria'],
    ] as const)
      await f.scripted('config', 'set', key, value, '--user')
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--until',
      'draft',
      '--points',
      'spec,result',
      '--runs',
      '4',
    ],
    ...['--hours', '1,2', '--questions', options.questions ?? 'model'],
  )
  Object.assign(f.env, options.env)
  const result = await f.watch([f.stop], { args: ['--interval', '5'] })
  expect(result.code, result.text).toBe(0)
  const run = f.runFor(String((item as typeof first).number))
  const types = f.events(run.slug).map(({ type }) => type)
  const turns = (of: string) =>
    run.headless?.turns.filter(({ step, review }) => step === of && !review)
  return { f, run, types, plans: turns('plan'), builds: turns('build') }
}
const answered = ['factory.answered', 'headless.replied']

it.concurrent('settles a question of the review and lists the choice in the draft', async () => {
  const { f, run, types } = await watched(first, {
    minimum: true,
    env: told({
      criteria: { rounds: [[ASKED], []] },
      'criteria/refute': {
        verdictRounds: [
          ['confirmed', 'Nothing says it.'],
          ['refuted', 'It says so now.'],
        ],
      },
    }),
  })
  expect(run.pr, JSON.stringify(run.headless?.stop)).toBeTruthy()
  expect(types.filter((type) => type === 'plan.reviewed')).toHaveLength(2)
  expect(types.filter((type) => answered.includes(type))).toEqual([])
  expect(f.sent()).toEqual([])
  const pull = JSON.parse(
    readFileSync(`${f.env.WL_SMOKE_PR}.items/${run.pr?.number}.json`, 'utf8'),
  ).body
  expect(pull).toContain('## Decided without the person')
  expect(pull).toContain(`- ${CHOICE}`)
})

it.concurrent('gives one more turn to a plan that asked by itself', async () => {
  const { run, plans } = await watched(ASKING)
  expect(run.pr, JSON.stringify(run.headless?.stop)).toBeTruthy()
  expect(plans).toMatchObject([{}, { corrected: true }])
  expect(plans).toHaveLength(2)
})

it.concurrent('gives one more turn to a plan whose check for the person was refused', async () => {
  const { run, types, plans } = await watched(first, { env: { WHOLELOOP_TEST_PERSON_CHECK: '1' } })
  expect(run.pr, JSON.stringify(run.headless?.stop)).toBeTruthy()
  expect(types.filter((type) => type === 'headless.refused')).toHaveLength(1)
  expect(plans).toMatchObject([{ refused: true }, { corrected: true }])
})

it.concurrent('waits for the person when the second turn asks again', async () => {
  const { f, run, plans } = await watched(ASKING, { env: { WHOLELOOP_TEST_STILL_ASKS: '1' } })
  expect(run.headless?.stop).toMatchObject({ reason: 'person', step: 'plan' })
  expect(plans).toHaveLength(2)
  expect(f.sent()).toHaveLength(1)
})

it.concurrent('leaves to the person what the task says that is theirs', async () => {
  const { run } = await watched(OPEN_QUESTION)
  expect(run.headless?.stop).toMatchObject({ reason: 'person', step: 'plan' })
  expect(run.specHash).toBeNull()
})

it.concurrent('gives one more turn to a build that asked, and no other', async () => {
  const [once, always] = await Promise.all(
    ['once', 'always'].map((asks) =>
      watched(first as object, { env: { WHOLELOOP_TEST_BUILD_ASKS: asks } }),
    ),
  )
  expect(once?.run.pr, JSON.stringify(once?.run.headless?.stop)).toBeTruthy()
  expect(once?.builds?.slice(0, 2)).toMatchObject([{}, { corrected: true }])
  expect(always?.run.headless?.stop).toMatchObject({ reason: 'person', step: 'build' })
  expect(always?.builds).toHaveLength(2)
})

it.concurrent('refuses a plan that settles a question without the grant', async () => {
  const { run, types } = await watched(first as object, {
    questions: 'person',
    env: { WHOLELOOP_TEST_SETTLES: '1' },
  })
  expect(run.specHash).toBeNull()
  expect(types).not.toContain('plan.approved')
  expect(run.headless?.stop?.message).toContain('settles them without the person')
  expect(run.headless?.stop?.message).toContain(CHOICE)
})
