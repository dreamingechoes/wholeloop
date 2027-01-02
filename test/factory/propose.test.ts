// A task of two lines gets criteria from wl, and the person or a granted policy accepts them (#546).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { run } from '../../src/cli/run.js'
import { readRunFile } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { told } from '../review/angles-fixture.js'
import { isolatePath } from './fixture.js'
import { watchFixture } from './watch-fixture.js'

const SHORT = {
  ...QUEUE[0],
  title: 'Titles have double spaces',
  body: 'Type: fix\n\nIt looks careless in the list.',
}
const ONE = 'Repeated spaces collapse — checked by test "collapses repeated spaces"'
const SPEC = (question = '') =>
  `# Titles have double spaces\n\n## Goal\nTitles have one space.\n\n## Acceptance criteria\n- [ ] ${ONE}\n\n## Checks\nnpm test\n\n## Open questions\n${question}`
const TAB = 'Does a tab count as a space?'
const FOUND = { level: 'serious', file: 'spec.md', line: 4, note: 'Nobody asked for this.' }

async function board(
  {
    question = '',
    minimum = false,
    grant = [] as string[],
    angles = {} as Parameters<typeof told>[0],
    incomplete = 'propose',
  } = {},
  queue: Parameters<typeof configureFactory>[1] = [SHORT],
) {
  const f = watchFixture()
  isolatePath(f)
  const file = await configureFactory(f, queue)
  f.env.WHOLELOOP_TEST_RUN_SPEC = SPEC(question)
  Object.assign(f.env, told(angles))
  await f.scripted('config', 'set', 'queue-incomplete', incomplete, '--user')
  if (minimum)
    for (const [key, value] of [
      ['review-model', 'fixture/reader'],
      ['plan-minimum', '10'],
      ['plan-rounds', '1'],
      ['plan-angles', 'criteria,scope'],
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
    ...['--hours', '1,2', '--paths', 'titles.js,titles.test.js', ...grant],
  )
  const prompts = () =>
    readFileSync(f.log, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('{"step"'))
      .map((line) => JSON.parse(line).prompt as string)
  const spec = () => readRunFile(f.store, f.runFor('31').id, 'spec.md') ?? ''
  return { ...f, file, prompts, spec }
}
const every = { args: ['--interval', '5'] }

it.concurrent('asks the person, corrects what they say and builds what they accept', async () => {
  const f = await board({ question: `- ${TAB}`, grant: ['--comment'] })
  const wanted =
    'Repeated spaces collapse, and tabs too — checked by test "collapses repeated spaces"'
  const stops: unknown[] = []
  const shown: string[] = []
  const answer = (text: string) => async () => {
    const { headless, slug, specHash, trackerComment } = f.runFor('31')
    expect(specHash).toBeNull()
    expect(trackerComment).toBeUndefined()
    stops.push(headless?.stop)
    shown.push(await f.scripted('status'))
    expect((await f.command(['answer', slug, text])).code).toBe(0)
  }
  const { code, text } = await f.watch([answer(`Write: ${wanted}`), answer('Yes.'), f.stop], every)
  expect(code, text).toBe(0)
  const { slug, pr, criteria, policyDecisions = [], headless } = f.runFor('31')
  expect(pr, JSON.stringify(headless?.stop)).toBeTruthy()
  expect(stops).toEqual([
    expect.objectContaining({ proposal: 'question', step: 'plan', reason: 'person' }),
    expect.objectContaining({ proposal: 'open', step: 'plan', reason: 'person' }),
  ])
  expect(shown[0]).toContain(
    [
      'Are these the criteria of “Titles have double spaces”?',
      '    - Repeated spaces collapse',
      `    Not clear: ${TAB}`,
      `    Next: wl answer ${slug} "<your answer, and what to change>".`,
    ].join('\n'),
  )
  expect(shown[1]).toContain('    - Repeated spaces collapse, and tabs too\n    Next: wl answer')
  // The yes is about this exact spec, so it is the person who approved it.
  expect(policyDecisions.map(({ point }) => point)).not.toContain('spec')
  expect(criteria).toEqual({ accepted: 'person', lines: [{ text: wanted, from: 'answer' }] })
  expect(f.spec()).toMatch(/^criteria: proposed by wl, .+ The person accepted them$/m)
  const said = 'The task had no acceptance criteria. wl proposed one, and the person accepted them.'
  for (const output of [
    await f.scripted('status', slug),
    await f.scripted('factory', 'report'),
    await f.scripted('log', slug),
  ])
    expect(output).toContain(said)
  const comments = readFileSync(`${f.file}.comments`, 'utf8').trim().split('\n')
  // Its only comment waited until there was something to say.
  expect(comments).toHaveLength(1)
  expect(JSON.parse(comments[0] ?? '').body).toContain(
    `${said}\n- Repeated spaces collapse, and tabs too (from an answer of the person)`,
  )
  expect(f.pullRequests()[0]?.body).toContain(`## Acceptance criteria\n${said}`)
})

it.concurrent('builds nothing after a no, and does not propose again once it is dropped', async () => {
  const f = await board()
  const { code, text } = await f.watch(
    [
      () => f.scripted('answer', f.runFor('31').slug, 'no'),
      async () => {
        const { slug, headless, specHash } = f.runFor('31')
        expect(headless?.stop).toMatchObject({ proposal: 'refused', reason: 'person' })
        expect(specHash).toBeNull()
        // The refusal took no turn of a model.
        expect(headless?.turns).toHaveLength(1)
        await f.scripted('drop', slug, 'It has to say more.')
      },
      f.stop,
    ],
    every,
  )
  expect(code, text).toBe(0)
  const next = JSON.parse(await f.scripted('factory', 'next', '--json'))
  const { slug } = f.runFor('31')
  expect(next).toMatchObject({
    next: [],
    left: [
      {
        id: '31',
        reason: `has no acceptance criteria, and ${slug} was dropped with those that wl proposed`,
      },
    ],
  })
})

it.concurrent('lets a granted policy accept them after a review that reaches its minimum', async () => {
  const f = await board({ minimum: true, grant: ['--criteria', 'proposed'] })
  const { code, text } = await f.watch([f.stop], every)
  expect(code, text).toBe(0)
  const { slug, pr, criteria, policyDecisions = [], headless } = f.runFor('31')
  expect(pr, JSON.stringify(headless?.stop)).toBeTruthy()
  expect(criteria).toEqual({ accepted: 'policy', lines: [{ text: ONE, from: 'task' }] })
  expect(policyDecisions.find(({ point }) => point === 'spec')?.evidence).toMatch(
    /Its review by angles 10, 10, minimum 10\. wl proposed its criteria, and no person read them\.$/,
  )
  expect(f.spec()).toContain('A policy accepted them after their review, and no person did')
  expect(await f.scripted('status', slug)).toContain('and no person did.')
})

it.concurrent.each([
  ['nobody granted it', { minimum: true }, { proposal: 'open' }],
  [
    'it has a question',
    { question: `- ${TAB}`, minimum: true, granted: true },
    { proposal: 'question' },
  ],
  [
    'its review stays below the minimum',
    {
      ...{ minimum: true, granted: true },
      angles: {
        criteria: { rounds: [[FOUND]] },
        'criteria/refute': { verdicts: { 1: ['confirmed', 'It is new.'] } },
      },
    },
    { held: true },
  ],
  [
    'its review is incomplete',
    { minimum: true, granted: true, angles: { criteria: { silent: 9 } } },
    { reason: 'client', message: expect.stringContaining('No answer from criteria') },
  ],
] as const)('stops the run when %s', async (_name, given, stop) => {
  const { granted = false, ...options } = { granted: false, ...given }
  const f = await board({
    ...(options as object),
    grant: granted ? ['--criteria', 'proposed'] : [],
  })
  const { code, text } = await f.watch([f.stop], every)
  expect(code, text).toBe(0)
  const taken = f.runFor('31')
  expect(taken.headless?.stop).toMatchObject({ reason: 'person', ...stop, step: 'plan' })
  expect(taken.specHash).toBeNull()
})

it.concurrent('leaves a task alone that has criteria, and one that nobody lets wl complete', async () => {
  const f = await board({ incomplete: 'ask' }, [SHORT, QUEUE[1]])
  const { code, text } = await f.watch([f.stop], every)
  expect(code, text).toBe(0)
  const [short, whole] = [f.runFor('31'), f.runFor('32')]
  expect(short.criteria).toBeUndefined()
  expect(short.headless?.stop?.message).toContain('written acceptance criteria')
  expect(whole.pr).toBeTruthy()
  const written = f.prompts().filter((prompt) => prompt.includes('Read .wholeloop'))
  for (const prompt of f.prompts().filter((one) => one.includes('issue.md')))
    expect(prompt).toContain('Keep its acceptance criteria verbatim and use the recorded type')
  expect(written.join('\n')).not.toContain('propose them')
  expect(readRunFile(f.store, whole.id, 'spec.md')).not.toContain('criteria:')
})

it.concurrent('refuses the grant without a minimum, and says what to set', async () => {
  const f = watchFixture()
  await configureFactory(f, [SHORT])
  const grant = async (...more: string[]) => {
    const io = memoryIo(f.project, f.env)
    const code = await run(['policy', 'grant', '--without-walls', ...more], io)
    return { code, output: [...io.stdout, ...io.stderr].join('\n') }
  }
  const refused = await grant('--points', 'spec', '--criteria', 'proposed')
  expect(refused.code).toBe(3)
  expect(refused.output).toContain('wl config set plan-minimum 10 --user')
  expect((await grant('--criteria', 'proposed')).code).toBe(2)
  expect((await grant('--points', 'spec', '--criteria', 'anyone')).code).toBe(2)
  await f.scripted('config', 'set', 'plan-minimum', '9', '--user')
  const granted = await grant('--points', 'spec', '--criteria', 'proposed')
  expect(granted.output).toContain('once every angle of the review of the spec gives 9 or more')
  expect(granted.output).toContain('wl config set queue-incomplete propose')
  await f.scripted('config', 'set', 'plan-minimum', '8', '--user')
  expect(await f.scripted('policy', 'show')).toContain(
    'so criteria that wl proposes are not accepted until there is a new grant.',
  )
})
