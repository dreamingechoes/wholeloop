// Reserved checks after a crash, with the variables of a person, and where the policy does not need them (#684).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { alive, crashDuring } from '../helpers/crash.js'
import { crashBefore, grant, only } from './recovery-fixture.js'
import { answers, asked, every, logged, reserving, trims } from './reserve-fixture.js'
import { built, granted, POINTS, planned, run, turnsOf } from './reserve-planned.js'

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
