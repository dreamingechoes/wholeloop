// A policy gets reserved checks from a model that does not build, before the build starts (#684).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { git } from '../../src/shared/git.js'
import { reservedFolder } from '../../src/state/reserved.js'
import { alive, crashDuring } from '../helpers/crash.js'
import { repeatFixture } from '../helpers/temp.js'
import { told } from '../review/angles-fixture.js'
import { fixture, idea } from './headless-fixture.js'
import { folders, minimum } from './held-fixture.js'
import { APPROVE, crashBefore, eventsOf, type Fixture, grant, only } from './recovery-fixture.js'
import {
  type Answers,
  absent,
  answers,
  asked,
  every,
  logged,
  MARK,
  NAMED,
  named,
  reserving,
  TRIMS,
  trims,
} from './reserve-fixture.js'

/** A plan that the person approved, and a review by angles that lets a policy decide alone. */
const planned = repeatFixture(async () => {
  const f = await fixture()
  // Nobody wrote how often this repository stops, so the default asks for the result.
  const path = join(f.root, '.wholeloop', 'config.json')
  const { approvals: _approvals, ...config } = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, JSON.stringify(config))
  git(f.root, ['commit', '-qam', 'chore: leave the approvals open'])
  git(f.root, ['push', '-q', 'origin', 'HEAD'])
  await grant(f, 'planned')
  await f.invoke(idea)
  await f.invoke(['run', only(f).slug, '--reply', APPROVE])
  await minimum(f)
  await f.invoke(['config', 'set', 'reserve-model', 'fixture/other', '--user'])
  return { f }
}, folders)
const POINTS = ['--points', 'result', '--review', 'angles', '--attempts', '3', '--hours', '1']
async function granted(more = ['--reserved'], model?: string) {
  const { f } = await planned()
  if (model) await f.invoke(['config', 'set', 'reserve-model', model, '--user'])
  await grant(f, 'built', ...POINTS, ...more)
  return f
}
const run = (f: Fixture, given: Answers = {}, env: NodeJS.ProcessEnv = {}) =>
  f.invoke(['run', only(f).slug], { ...told({}), ...answers(given), ...env })
const built = async (f: Fixture, given: Answers) => {
  const { code, result } = await run(f, given)
  expect(code, JSON.stringify(result.stop)).toBe(0)
}
const turnsOf = (f: Fixture) => only(f).headless?.turns ?? []

describe('a policy that needs them', () => {
  it('can change the second reader after sign-in but never the writer or the build', async () => {
    const f = await granted()
    writeExecutable(
      join(dirname(f.log), 'claude'),
      readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
    )
    await f.invoke(['config', 'set', 'reader-fallback', 'claude:separate', '--user'])
    const given = { writer: [every], reader: [asked(1)] }
    const blocked = { WHOLELOOP_TEST_RUN_ERROR: 'Please sign in again.' }
    const writer = await run(f, given, { ...blocked, WHOLELOOP_TEST_DENIED_QUESTION: 'writer' })
    expect(writer.result.stop.reason).toBe('client')
    expect(turnsOf(f).filter(({ reserves }) => reserves)).toMatchObject([
      { client: 'opencode', reserves: 'rules' },
    ])
    const second = await run(f, given, { ...blocked, WHOLELOOP_TEST_DENIED_QUESTION: 'reader' })
    expect(second.code, JSON.stringify(second.result.stop)).toBe(0)
    expect(eventsOf(f).find(({ type }) => type === 'reserved.written')).toMatchObject({
      writer: { client: 'opencode', model: 'fixture/other' },
      reader: { client: 'claude', model: 'separate' },
    })
    const last = turnsOf(f)
      .filter(({ reserves }) => reserves)
      .at(-1)
    expect(last).toMatchObject({
      client: 'claude',
      model: 'separate',
      insteadOf: { client: 'opencode' },
    })
    expect(
      turnsOf(f)
        .filter(({ reserves, client }) => !reserves && client)
        .every(({ client }) => client === 'opencode'),
    ).toBe(true)
  })

  it('builds only with checks that a second reader kept, and says who wrote them', async () => {
    const f = await granted()
    const { code, result } = await run(f, {
      writer: [every + trims + named],
      reader: [`${asked(1, 2)}\n3. beyond: The task names no function.`],
      calls: [['status']],
    })
    expect(code, JSON.stringify(result.stop)).toBe(0)
    const { slug, id } = only(f)
    expect(only(f)).toMatchObject({
      reserved: { count: 2, by: 'model' },
      reservedWritten: { count: 2, left: 1, writer: { model: 'fixture/other' } },
      lastCheck: { passed: true, reserved: { count: 2, failed: [] } },
    })
    const evidence = only(f).policyDecisions?.find(({ point }) => point === 'result')
    expect(JSON.stringify(evidence)).toContain(
      '2 reserved checks passed. A model wrote them, and no person read them.',
    )
    // Nobody who builds meets them, and the record has no word of them.
    const [writer, reader] = reserving(f)
    expect(writer?.files[0]).toContain('Trim task titles')
    expect(reader?.prompt).toContain(MARK)
    for (const turn of logged(f).filter(({ step }) => step === 'plan' || step === 'build'))
      expect(turn.prompt).not.toContain(MARK)
    expect(JSON.stringify(eventsOf(f))).not.toMatch(new RegExp(`${MARK}|${NAMED}`))
    // It has no command of wl either.
    expect(logged(f).filter(({ called }) => called)).toMatchObject([{ status: 3 }, { status: 3 }])
    // Each turn has its place in the record and in the cost, and none counts as an attempt.
    expect(turnsOf(f).flatMap(({ reserves }) => reserves ?? [])).toEqual(['rules', 'second look'])
    expect(only(f).attempts).toBe(1)
    const cost = await f.invoke(['cost', slug])
    expect(cost.result.models).toContainEqual(
      expect.objectContaining({ reserved: true, model: 'fixture/other', turns: 1 }),
    )
    // The person sees what was left out, with the reason.
    expect(await f.text(['plan', 'reserve', slug])).toContain(
      `- ${NAMED}. The task names no function.`,
    )
    expect(existsSync(join(f.store, 'runs', id, 'reserved-draft', 'reserved'))).toBe(false)
    expect(readdirSync(reservedFolder(f.store, id)).sort()).toEqual([
      ...['every.js', 'reserved.md', 'trims.js'],
    ])
  })

  it('sends back once what cannot start, and then leaves it out', async () => {
    const f = await granted()
    await built(f, { writer: [every + absent], reader: [asked(1)] })
    const turns = reserving(f)
    expect(turns.map(({ reserve }) => reserve)).toEqual(['writer', 'writer', 'reader'])
    expect(turns[1]?.prompt).toContain('"Titles are short": It gave no answer')
    expect(turns[1]?.prompt).toContain(every)
    expect(turns[2]?.prompt).not.toContain('Titles are short')
    expect(only(f)).toMatchObject({ reserved: { count: 1 }, reservedWritten: { left: 1 } })
  })

  it.each([
    ['all of them pass without the change', { writer: [trims] }],
    [
      'the second reader keeps none that fails today',
      {
        writer: [every + trims],
        reader: [`1. beyond: No.\n${asked(2)}`],
      },
    ],
    ['the writer has none', { writer: ['No checks.'] }],
  ])('waits once for the person when %s', async (_, given) => {
    const f = await granted()
    const { code, result } = await run(f, given)
    expect(code).not.toBe(0)
    expect(result.stop).toMatchObject({
      ...{ reason: 'person', step: 'build' },
      message: expect.stringContaining('none was left for this task. Nothing was built.'),
      next: expect.stringContaining('wl plan reserve'),
    })
    expect(only(f)).toMatchObject({ reservedWritten: { count: 0 }, history: [] })
    const before = logged(f).length
    expect((await run(f)).result.stop.reason).toBe('person')
    expect(logged(f)).toHaveLength(before)
  })

  it('goes on with one that the person wrote instead', async () => {
    const f = await granted()
    await run(f, { writer: ['No checks.'] })
    const { slug, id } = only(f)
    const file = join(reservedFolder(f.store, id), 'reserved.md')
    await f.invoke(['plan', 'reserve', slug])
    writeFileSync(file, `- [ ] ${TRIMS} — checked by command "node titles.test.js"\n`)
    expect((await f.invoke(['plan', 'check', slug])).code).toBe(0)
    expect((await f.invoke(['plan', 'approve', slug])).code).toBe(0)
    const { code, result } = await run(f)
    expect(code, JSON.stringify(result.stop)).toBe(0)
    expect(only(f).reserved).not.toHaveProperty('by')
  })

  it('asks a reader again who did not answer for each one, and then builds nothing', async () => {
    const f = await granted()
    const { result } = await run(f, { writer: [every + trims], reader: [asked(1)] })
    expect(reserving(f).map(({ reserve }) => reserve)).toEqual(['writer', 'reader', 'reader'])
    expect(result.stop).toMatchObject({
      reason: 'client',
      message: expect.stringContaining('did not answer for each check'),
    })
    expect(only(f)).not.toHaveProperty('reservedWritten')
    // The next run starts them again, and nothing of the first one is in the way.
    const again = await run(f, { writer: [every], reader: [asked(1)] })
    expect(again.code, JSON.stringify(again.result.stop)).toBe(0)
  })

  it('stops when the settings changed and the writer would also build', async () => {
    const f = await granted()
    await f.invoke(['config', 'set', 'reserve-model', 'local', '--user'])
    const { result } = await run(f, { writer: [every] })
    expect(result.stop).toMatchObject({
      reason: 'refused',
      message: expect.stringContaining('would do both'),
      next: expect.stringContaining('reserve-model'),
    })
    expect(reserving(f)).toEqual([])
  })
})

it('writes them again after the controller was killed, and measures the turn that was lost', async () => {
  const f = await granted()
  const { slug } = only(f)
  const client = await crashDuring('none', ['run', slug], f.root, {
    ...f.environment(),
    ...answers({ writer: [every], hangs: 1 }),
  })
  expect(only(f).headless?.current).toMatchObject({ step: 'build', reserves: 'rules' })
  await built(f, { writer: [every], reader: [asked(1)] })
  expect(alive(client)).toBe(false)
  expect(only(f)).toMatchObject({ reserved: { count: 1 }, attempts: 1 })
  const [lost, ...rest] = turnsOf(f).filter(({ reserves }) => reserves)
  expect(lost).toMatchObject({ interrupted: true, reserves: 'rules', model: 'fixture/other' })
  expect(rest.map(({ reserves }) => reserves)).toEqual(['rules', 'second look'])
  expect(git(f.root, ['worktree', 'list'])).not.toContain('reserved')
})

it('gives no turn a variable that only the person has', async () => {
  const f = await granted()
  const names = join(f.store, 'names.jsonl')
  const given = { writer: [every], reader: [asked(1)] }
  await run(f, given, { WHOLELOOP_TEST_NAMES: names, PRIVATE_KEY_OF_A_PERSON: 'x' })
  const started = readFileSync(names, 'utf8').trim().split('\n')
  expect(started.length).toBeGreaterThan(3)
  for (const turn of started) expect(turn).not.toContain('PRIVATE_KEY_OF_A_PERSON')
})

describe('a policy that does not need them', () => {
  it('gets them once a model is chosen, also from the one that builds', async () => {
    const f = await granted([], 'fixture/local')
    await built(f, { writer: [every], reader: [asked(1)] })
    expect(only(f)).toMatchObject({
      reserved: { count: 1, by: 'model' },
      reservedWritten: { sameModel: true },
    })
  })

  it('builds without any when none is left', async () => {
    const f = await granted([])
    await built(f, { writer: [trims] })
    expect(only(f)).toMatchObject({ reservedWritten: { count: 0, left: 1 } })
    expect(only(f)).not.toHaveProperty('reserved')
    expect(reserving(f)).toHaveLength(2)
  })

  it('leaves out the tasks of a difficulty that has none', async () => {
    const f = await granted([])
    await f.invoke(['config', 'set', 'reserved-for', 'hard', '--user'])
    await built(f, { writer: [every] })
    expect(reserving(f)).toEqual([])
    expect(only(f)).not.toHaveProperty('reservedWritten')
  })
})

describe('a build that was made before the policy asked for them', () => {
  it.each(['result', 'ready'])('waits for the person at %s', async (point) => {
    const { f } = await planned()
    const points = point === 'result' ? [] : POINTS
    await grant(f, point === 'result' ? 'built' : 'draft', ...points)
    await f.invoke(['config', 'set', 'reserve-model', 'fixture/other', '--user'])
    // Without a rule from the writer, this build goes on.
    await run(f, { writer: ['No checks.'] })
    expect(only(f).lastCheck).toMatchObject({ passed: true })
    // It asked for the result then, and its answer is not what this policy is about.
    if (point === 'result') crashBefore(f, 'headless.stopped')
    await grant(f, 'ready', '--points', 'result,ready', ...POINTS.slice(2), '--reserved')
    const before = logged(f).length
    const { result } = await run(f)
    expect(result.stop, JSON.stringify(result.stop)).toMatchObject({ reason: 'person' })
    expect(JSON.stringify(result.stop)).toContain('needs reserved checks that passed')
    expect(logged(f)).toHaveLength(before)
    expect(only(f).policyDecisions?.map((one) => one.point) ?? []).not.toContain(point)
  })
})
