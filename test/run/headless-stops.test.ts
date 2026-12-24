// Temporary repositories and a native fixture verify the controller through its ordinary commands.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { askedWords } from '../../src/run/reply.js'
import { findRun } from '../../src/state/runs.js'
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
      '--until',
      'planned',
      '--hours',
      mode === 'timeout' ? String(2 / 3600) : '0.01',
    ])
    const result = await f.invoke(idea, { WL_TEST_RUN_MODE: mode })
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

it('starts a new client session when a run resumes after a refusal', async () => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--until', 'planned', '--hours', '0.01'])
  const stopped = await f.invoke(idea, { WL_TEST_RUN_MODE: 'refusal' })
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
