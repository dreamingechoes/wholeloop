// The forecast of a step in the commands that start one, from recorded runs (#512).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildCost } from '../../src/cost/report.js'
import { samplesOf } from '../../src/cost/samples.js'
import type { NewEvent, RunEvent } from '../../src/state/events.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { SPEC } from '../helpers/flow.js'
import { tempDir } from '../helpers/temp.js'
import { fixture, idea, slug } from '../run/headless-fixture.js'

const MODEL = { client: 'opencode', model: 'fixture/local' }
type Turn = Extract<NewEvent, { type: 'headless.turn' }>['turn']
const day = (minute: number) => new Date(Date.UTC(2026, 10, 1, 10, minute)).toISOString()
const turn = (step: Turn['step'], minute: number, more: Partial<Turn> = {}): NewEvent => ({
  type: 'headless.turn',
  turn: {
    step,
    at: day(minute),
    seconds: 120,
    tokens: 4000,
    recorded: [step === 'plan' ? 'plan.approved' : 'build.committed'],
    ...MODEL,
    ...more,
  },
})
const APPROVED: NewEvent = { type: 'plan.approved', hash: 'h1' }
const COMMITTED: NewEvent = { type: 'build.committed', commit: 'c1' }
const events = (...items: NewEvent[]) =>
  items.map((event, index) => ({
    schema: 'wholeloop/event@2',
    run: 'one',
    repo: '/here',
    at: day(index),
    ...event,
  })) as RunEvent[]

describe('the steps that count', () => {
  const none = { recorded: [] }
  it.each<[string, NewEvent[], [string, number, number][]]>([
    ['a build in one turn', [APPROVED, turn('build', 1), COMMITTED], [['build', 120, 4000]]],
    [
      'every turn until the commit, and no follow-up',
      [APPROVED, turn('build', 1, none), turn('build', 2), COMMITTED, turn('build', 3)],
      [['build', 240, 8000]],
    ],
    ['a plan', [turn('plan', 0), APPROVED], [['plan', 120, 4000]]],
    ['a turn with unknown tokens', [turn('build', 1, { tokens: null }), COMMITTED], []],
    [
      'a turn that only knows its allowance',
      [turn('build', 1, { allowance: true }), COMMITTED],
      [],
    ],
    ['an interrupted turn', [turn('build', 1, { interrupted: true }), COMMITTED], []],
    ['a build that stopped', [turn('build', 1, none)], []],
    [
      'a build that went on with another model',
      [turn('build', 1, none), turn('build', 2, { model: 'fixture/hard' }), COMMITTED],
      [],
    ],
    [
      'a build that a session began',
      [APPROVED, { type: 'check.recorded' } as unknown as NewEvent, turn('build', 5), COMMITTED],
      [],
    ],
    ['the review of a build', [turn('build', 1, { review: 'r1' })], []],
    [
      'a build of a session that was measured',
      [APPROVED, { ...COMMITTED, cost: { ...MODEL, seconds: 60, tokens: 900 } }],
      [['build', 60, 900]],
    ],
    ['a build of a session that was not', [APPROVED, COMMITTED], []],
  ])('are read from %s', (_name, items, expected) => {
    expect(
      samplesOf(events(...items), '/here').map(({ step, seconds, tokens }) => [
        step,
        seconds,
        tokens,
      ]),
    ).toEqual(expected)
  })
})

type Fixture = Awaited<ReturnType<typeof fixture>>
/** Runs that ended here before, with a plan and a build each. */
function earlier(f: Fixture, count: number, more: Partial<Turn> = {}) {
  for (let index = 0; index < count; index += 1) {
    const add = (event: NewEvent) => appendEvent(f.store, `earlier-${index}`, f.root, event)
    add({ type: 'plan.started', slug: `earlier-${index}`, idea: 'Earlier work', workType: 'fix' })
    add(APPROVED)
    add(turn('plan', index, more))
    add(COMMITTED)
    add(turn('build', index, more))
    add({
      type: 'headless.stopped',
      stop: { reason: 'endpoint', message: 'Reached draft.', next: 'Review it.' },
    } as NewEvent)
  }
}
const ENOUGH = 'about 2 minutes and about 4k output tokens (5 '

it('says it when a plan is approved, and tells later how good it was', async () => {
  const f = await fixture()
  earlier(f, 5)
  await f.invoke(['plan', 'start', slug, 'Trim task titles', '--type', 'fix'])
  const run = findRun(f.store, f.root, slug)
  const add = (event: NewEvent) => appendEvent(f.store, run?.id ?? '', f.root, event)
  writeFileSync(specPath(f.root, slug), SPEC)
  const said = await f.text(['plan', 'approve', slug])
  expect(said).toContain(
    `Usually: ${ENOUGH}builds of normal difficulty with opencode fixture/local)`,
  )
  expect(await f.text(['cost', slug])).toContain(
    'Forecast of the build: about 2 minutes and about 4k output tokens, from 5 earlier ones. What it cost is not known yet.',
  )
  // Later work of the repository changes what is usual, and not what was said.
  earlier(f, 30, { seconds: 900, tokens: 50_000 })
  add(COMMITTED)
  add(turn('build', 59, { seconds: 500 }))
  expect(await f.text(['cost', slug])).toContain(
    'from 5 earlier ones. It took 8m 20s and 4.0k, outside the range.',
  )
  const { result } = await f.invoke(['cost', slug])
  expect(result.forecasts).toMatchObject([
    { step: 'build', steps: 5, scope: 'repository', result: { seconds: 500, tokens: 4000 } },
  ])
})

it('says it for a research, or that there is nothing to compare', async () => {
  const f = await fixture()
  const start = (name: string) => f.invoke(['discover', 'start', name, 'What happens to spaces?'])
  expect((await start('no-client')).result.usually).toBeNull()
  expect(await f.text(['discover', 'start', 'other-spaces', 'Which spaces stay?'])).toContain(
    'Usually: unknown, because wl does not run inside a client here',
  )
})

it('measures the work of a session, unless a part of it is unknown', async () => {
  const f = await fixture()
  const home = tempDir()
  const folder = join(home, 'projects', 'example')
  mkdirSync(folder, { recursive: true })
  let id = 0
  let talk = ''
  const says = (seconds: number, message: object) =>
    appendFileSync(
      join(folder, `${talk}.jsonl`),
      `${JSON.stringify({
        type: 'role' in message ? 'assistant' : 'user',
        timestamp: new Date(Date.now() + seconds * 1000).toISOString(),
        message,
      })}\n`,
    )
  const answers = (seconds: number, model: string) => {
    id += 1
    says(seconds, {
      role: 'assistant',
      id: `m${id}`,
      model,
      content: [],
      usage: { input_tokens: 1, output_tokens: 700 },
    })
  }
  const research = async (name: string, ...models: string[]) => {
    talk = name
    const session = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: talk }
    says(-60, { content: 'Find it out.' })
    answers(-50, models[0] ?? '')
    const { result } = await f.invoke(['discover', 'start', name, 'Which spaces stay?'], session)
    for (const model of models) answers(0, model)
    const text =
      '\n## Question\nWhich?\n\n## Answer\nAll.\n\n## Findings\n- All stay. Source: a search.\n'
    writeFileSync(result.brief, `# Which spaces stay?\n${text}\n## Unknowns\nNone known.\n`)
    const done = await f.invoke(['discover', 'finish', name], session)
    expect(done.code, JSON.stringify(done.result)).toBe(0)
    const finished = readRun(f.store, result.run).find(({ type }) => type === 'discover.finished')
    return { usually: result.usually, cost: finished && 'cost' in finished && finished.cost }
  }
  for (const name of ['one', 'two', 'three', 'four', 'five']) {
    const { usually, cost } = await research(`${name}-spaces`, 'example-large')
    expect(usually).toBeNull()
    expect(cost).toMatchObject({ client: 'claude', model: 'example-large', tokens: 1400 })
  }
  // Two models worked on it, so it says nothing about either.
  const { usually, cost } = await research('six-spaces', 'example-large', 'example-small')
  expect(usually).toMatchObject({ step: 'discover', steps: 5, tokens: { from: 1400, to: 1400 } })
  expect(cost).toBeFalsy()
})

it('measures a build of a session, and not the last part of one that was interrupted', () => {
  const store = tempDir()
  const home = tempDir()
  const repo = '/here'
  const session = { client: 'claude', id: 'talk' }
  const folder = join(home, 'projects', 'example')
  mkdirSync(folder, { recursive: true })
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 10, minute))
  const says = (minute: number, message: object, type = 'assistant') =>
    appendFileSync(
      join(folder, 'talk.jsonl'),
      `${JSON.stringify({ type, timestamp: at(minute).toISOString(), message })}\n`,
    )
  const answers = (minute: number) =>
    says(minute, {
      role: 'assistant',
      id: `m${minute}`,
      model: 'example-large',
      content: [],
      usage: { input_tokens: 1, output_tokens: 1000 },
    })
  const cost = (slug: string, ...types: string[]) => {
    const add = (minute: number, event: object) =>
      appendEvent(store, slug, repo, { session, ...event } as NewEvent, at(minute))
    add(0, { type: 'plan.started', slug, idea: 'Trim titles', workType: 'fix' })
    types.forEach((type, index) => {
      add(11 + index * 10, {
        type,
        ...(type === 'plan.approved' ? { hash: `h${index}` } : { note: 'Found it.' }),
      })
    })
    const run = findRun(store, repo, slug)
    if (!run) throw new Error('no run')
    const pending = { ...COMMITTED, session, run: slug, repo, schema: 'wholeloop/event@2' }
    const env = { HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'talk' }
    return buildCost(store, run, env, { ...pending, at: at(45).toISOString() } as RunEvent)
  }
  for (const minute of [0, 10, 20, 30, 40]) {
    says(minute, { content: 'Go on.' }, 'user')
    answers(minute + 4)
  }
  expect(cost('whole', 'plan.approved', 'build.noted')).toMatchObject({
    cost: { client: 'claude', model: 'example-large' },
  })
  expect(cost('parted', 'plan.approved', 'build.noted', 'plan.approved')).toEqual({})
})

it('says it before each step of a run, and what may not fit, and starts anyway', async () => {
  const f = await fixture()
  earlier(f, 5)
  const grant = [
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'planned',
    '--points',
    'spec',
    '--kinds',
    'fix',
  ]
  const roomy = await f.invoke([...grant, '--tokens', '20000,64000', '--hours', '1,4'])
  expect(roomy.result.enough).toEqual({ items: 4, like: 5, scope: 'repository' })
  expect(await f.text([...grant, '--tokens', '9000,24000', '--hours', '1,4'])).toContain(
    'Enough for about 3 items a day like the last 5.',
  )
  await f.invoke([...grant, '--tokens', '3000,24000', '--hours', '1,4'])
  const { result, err } = await f.invoke(idea)
  const name = result.slug
  expect(err).toContain(`${name}, plan. Usually: ${ENOUGH}plans with opencode fixture/local)`)
  expect(err).toContain('It may not fit, because the run has 3000 output tokens left.')
  expect(result.turns).toMatchObject([{ step: 'plan', recorded: ['plan.checked'] }])
  expect(result.forecasts).toMatchObject([{ step: 'plan', steps: 5 }])
  const kept = readRun(f.store, result.run).filter(({ type }) => type === 'step.forecast')
  expect(kept).toHaveLength(1)
})
