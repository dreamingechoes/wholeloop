// Temporary repositories and a native fixture verify the controller through its ordinary commands.
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { askedWords } from '../../src/run/reply.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { fixture, idea } from './headless-fixture.js'

it.each([
  ['refusal', 'refused', 'outside the recorded headless step'],
  ['permission', 'refused', 'client refused npm test'],
  ['client', 'client', 'Client unavailable'],
  ['idle', 'person', 'without the required recorded progress'],
  ['timeout', 'timeout', 'client timed out'],
])(
  'stops after one %s turn with a recorded report and next step',
  async (mode, reason, message) => {
    const f = await fixture()
    await f.invoke([
      'policy',
      'grant',
      '--without-walls',
      '--until',
      'planned',
      '--hours',
      mode === 'timeout' ? String(2 / 3600) : '0.01',
    ])
    const result = await f.invoke(idea, { WHOLELOOP_TEST_RUN_MODE: mode })
    expect(result, JSON.stringify(result.result)).toMatchObject({
      code: 3,
      result: {
        stop: { reason, message: expect.stringContaining(message), next: expect.any(String) },
      },
    })
    expect(readFileSync(f.log, 'utf8').trim().split('\n')).toHaveLength(1)
    expect(findRun(f.store, f.root, result.result.slug)?.headless?.stop).toEqual(result.result.stop)
    if (mode === 'timeout') {
      expect(result.result.stop.message).toContain(
        'The run reached its 2s time limit: client timed out.',
      )
      expect(result.result.stop.message).toContain('- plan: 1 turn(s), unknown output tokens,')
      expect(result.result.stop.next).toContain('wl policy grant')
    }
  },
)

it('stops a build whose check cannot run, without an attempt and with what is missing', async () => {
  const f = await fixture()
  // The base passes, and the changed file asks for a tool that is not there.
  await f.invoke([
    'config',
    'add-check',
    'test',
    'if grep -q fixture/local titles.js; then absent-linter .; else node titles.test.js; fi',
    '--replace',
  ])
  execFileSync('git', ['commit', '--quiet', '-am', 'chore: change the check'], { cwd: f.root })
  await f.invoke([
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--until',
    'built',
    '--hours',
    '0.02',
  ])
  const mode = { WHOLELOOP_TEST_RUN_FAILS: 'fixture/local', WHOLELOOP_TEST_RUN_FAILS_TIMES: '1' }
  const { result: asked } = await f.invoke(idea, mode)
  expect(await f.text(['plan', 'approve', asked.slug])).toContain('Approved')
  const built = await f.invoke(['run', asked.slug], mode)
  expect(built).toMatchObject({
    code: 3,
    result: {
      stop: {
        reason: 'refused',
        step: 'build',
        message:
          'The checks could not run: test, because absent-linter was not found. No attempt was used.',
        next: expect.stringContaining('Install what is missing or correct the command'),
      },
    },
  })
  expect(findRun(f.store, f.root, built.result.slug)?.attempts).toBe(0)
})

it('stops a build whose files change while they are checked, without an attempt', async () => {
  const f = await fixture()
  const check = 'node titles.test.js; if grep -q replace titles.js; then echo x >> stamp.txt; fi'
  await f.invoke(['config', 'add-check', 'test', check, '--replace'])
  execFileSync('git', ['commit', '--quiet', '-am', 'chore: change the check'], { cwd: f.root })
  await f.invoke([
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--until',
    'built',
    '--hours',
    '0.02',
  ])
  const mode = { WHOLELOOP_TEST_RUN_GIVES_UP: '1' }
  const { result: asked } = await f.invoke(idea, mode)
  expect(await f.text(['plan', 'approve', asked.slug])).toContain('Approved')
  const built = await f.invoke(['run', asked.slug], mode)
  expect(built).toMatchObject({
    code: 3,
    result: {
      stop: {
        ...{ reason: 'refused', step: 'build' },
        message: expect.stringContaining('stamp.txt changed again while the checks ran'),
        next: expect.stringContaining('wl config set rewritten-files "stamp.txt"'),
      },
    },
  })
  expect(findRun(f.store, f.root, built.result.slug)?.attempts).toBe(0)
})

it('says from when a run goes on that the time of the day cut, and wl run goes on with it', async () => {
  const f = await fixture()
  const turn = { step: 'plan' as const, seconds: 100, tokens: 1, recorded: [] }
  for (const event of [
    { type: 'plan.started', slug: 'other-work', workType: 'fix', idea: 'Other work' },
    { type: 'headless.started', client: 'opencode', model: null },
    { type: 'headless.turn', turn: { ...turn, at: new Date().toISOString() } },
  ] as const)
    appendEvent(f.store, 'other-work-fixture', f.root, event)
  await f.invoke([
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'planned',
    '--hours',
    `0.01,${102 / 3600}`,
  ])
  const { result } = await f.invoke(idea, { WHOLELOOP_TEST_RUN_HANG: 'plan' })
  const { slug, stop } = result
  expect(stop).toMatchObject({
    reason: 'timeout',
    resumes: expect.stringMatching(/T00:00:00\.000Z$/),
    message: expect.stringContaining('The limit of the run itself was not reached.'),
    next: `It goes on from ${stop.resumes} by itself under a factory watch. Without one, run wl run ${slug} from then.`,
  })
  expect(await f.text(['status'])).toContain(
    `waits for the allowance of a day, from ${stop.resumes}. Next: wl run ${slug}`,
  )
  // The next day starts without what this one used.
  rmSync(join(f.store, 'runs', 'other-work-fixture'), { recursive: true })
  const later = (await f.invoke(['run', slug])).result
  expect(later.turns).toHaveLength(2)
  // It gets as far as any idea does: a person approves its spec.
  expect(later.stop).toMatchObject({ reason: 'person', step: 'plan' })
})

it('starts a new client session when a run resumes after a refusal', async () => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.01'])
  const stopped = await f.invoke(idea, { WHOLELOOP_TEST_RUN_MODE: 'refusal' })
  expect(stopped.result.stop).toMatchObject({ reason: 'refused' })
  const resumed = await f.invoke(['run', stopped.result.slug])
  expect(resumed.result.turns).toHaveLength(2)
  const turns = readFileSync(f.log, 'utf8')
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
  expect(turns.length).toBeGreaterThan(1)
  // The resumed session remembered the refusal and tried the same read through the shell.
  expect(turns[1].argv).not.toContain('--session')
})

it.each([
  ['a question of the build', 'build', false, 'Which spaces?'],
  ['a question that kept a plan open', 'plan', true, 'Which spaces?'],
  // After a refusal, a build says what it was about to do, and nobody has to answer that.
  ['a build that wl refused', 'build', true, undefined],
] as const)('takes the words of the model for %s', (_, step, refused, words) => {
  const stop = { reason: 'person', step, message: 'The reason of wl.' } as const
  expect(askedWords(stop, { message: 'Which spaces?', ...(refused ? { refused } : {}) })).toBe(
    words,
  )
})
