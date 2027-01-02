// Temporary repositories and a native fixture verify the controller through its ordinary commands.
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { STEP } from '../../src/run/guard.js'
import { fixture, idea, slug } from './headless-fixture.js'

it('reports token limit use by step and refusal, with both next steps', async () => {
  const f = await fixture('spec')
  await f.invoke([
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'draft',
    '--tokens',
    '16,100',
    '--hours',
    '0.01',
  ])
  const stopped = await f.invoke(idea, { WHOLELOOP_TEST_RUN_MODE: 'refusal' })
  expect(stopped.result.turns[0]).toMatchObject({ refused: true, tokens: 4 })
  await f.invoke(['run', stopped.result.slug])
  const resumed = await f.invoke([
    'run',
    stopped.result.slug,
    '--reply',
    'I approve the spec as written.',
  ])
  const turns = resumed.result.turns
  expect(turns.map((turn: { step: string }) => turn.step)).toEqual([
    'plan',
    'plan',
    'plan',
    'build',
  ])
  const planSeconds = turns[0].seconds + turns[1].seconds + turns[2].seconds
  const total = planSeconds + turns[3].seconds
  expect(resumed.result.stop).toEqual({
    reason: 'limit',
    message: `The run reached its 16 output token limit.\nPolicy usage: run 16 output tokens, ${total}s; day 16 output tokens, ${total}s.\nRecorded turns:\n- plan: 3 turn(s), 12 output tokens, ${planSeconds}s; refused: 1 turn(s), 4 output tokens, ${turns[0].seconds}s.\n- build: 1 turn(s), 4 output tokens, ${turns[3].seconds}s; refused: 0 turn(s), 0 output tokens, 0s.\n- pull request: 0 turn(s), 0 output tokens, 0s; refused: 0 turn(s), 0 output tokens, 0s.`,
    next: `Raise the limit from your terminal with wl policy grant, then resume. Or open the committed build from your terminal with wl pr ${stopped.result.slug}.`,
  })
})

it('counts prior runs even when they stopped without a delegated decision', async () => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--runs', '1'])
  await f.invoke(idea)
  const next = await f.invoke(['run', '--idea', slug, '--type', 'fix'])
  expect(next).toMatchObject({ code: 3, result: { message: 'The daily run limit is 1.' } })
})

it.each(['compound', 'compound-once'])(
  'corrects %s once without widening permissions',
  async (mode) => {
    const f = await fixture()
    await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.01'])
    const result = await f.invoke(idea, { WHOLELOOP_TEST_RUN_MODE: mode })
    expect(result.result.turns, JSON.stringify(result.result)).toHaveLength(2)
    const turns = readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(turns[1].prompt).toContain('Run each wl command on its own.')
    expect(turns[1].argv).not.toContain('--session')
    expect(turns[1].config).toBe(turns[0].config)
    expect(result.result.stop.message).toContain(
      mode === 'compound' ? 'second command after one correction' : 'approval',
    )
  },
)

it('keeps the limits of a step whatever environment the client asks for', async () => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned'])
  const headless = ADAPTERS.opencode?.headless
  if (!headless) throw new Error('The fixture client has no headless adapter.')
  const start = headless.start
  const spy = vi.spyOn(headless, 'start').mockImplementation((request) => {
    const invocation = start(request)
    return { ...invocation, env: { ...invocation.env, [STEP]: 'build' } }
  })
  try {
    await f.invoke(idea)
  } finally {
    spy.mockRestore()
  }
  const [line = '{}'] = readFileSync(f.log, 'utf8').split('\n')
  expect(JSON.parse(line).step).toBe('plan')
})
