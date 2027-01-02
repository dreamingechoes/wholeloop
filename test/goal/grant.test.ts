// What a policy lets the factory start for a goal, and every reason for which it starts nothing (#606).
import { describe, expect, it } from 'vitest'
import { goalsFor, goesLast, inPlace } from '../../src/factory/work.js'
import { goalUseOf, roomFor } from '../../src/goal/grant.js'
import { storedPolicy } from '../../src/policy/policy.js'
import type { NewEvent } from '../../src/state/events.js'
import { withLocationEnv } from '../../src/state/location.js'
import { appendEvent } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { agreedGoal, GOAL } from './fixture.js'

// The store writes the real time in its events, so the passes of these cases follow it.
const NOW = Date.now()
const DAY = 86_400_000

async function granted(limit = 2) {
  const f = await agreedGoal()
  const goal = f.goal()
  const policy = async (...given: string[]) => {
    const { code, err } = await f.invoke(
      ...['policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned'],
      ...['--goals', `${GOAL}=${limit}`, ...given],
    )
    if (code) throw new Error(err)
    const stored = storedPolicy(f.store, f.repo)
    if (!stored?.goals?.[0]) throw new Error('no goal in the policy')
    return stored
  }
  let started = 0
  return {
    ...f,
    policy,
    /** An attempt that the factory, or the person, started so many days ago. */
    attempt({ days = 0, by = 'factory', dropped = false } = {}) {
      started += 1
      const slug = `attempt-${started}`
      const add = (event: NewEvent) => appendEvent(f.store, slug, f.repo, event)
      const at = new Date(NOW - days * DAY).toISOString()
      add({
        ...{ type: 'plan.started', slug, workType: 'feat', idea: slug, issue: null, at },
        goalOf: { run: goal?.id ?? '', slug: GOAL, ...(by === 'factory' ? { policy: 'p' } : {}) },
      } as NewEvent)
      if (dropped) add({ type: 'run.dropped', reason: 'It does not help.' } as NewEvent)
      return slug
    },
    async work(now = NOW) {
      const notes: string[] = []
      const policy = storedPolicy(f.store, f.repo)
      if (!policy) throw new Error('no policy')
      const io = { ...memoryIo(f.repo, f.env), clock: { now: () => now, sleep: async () => {} } }
      const found = await withLocationEnv(f.env, () =>
        goalsFor({ root: f.repo, store: f.store, io, notes }, policy, now),
      )
      return { ...found, notes }
    },
  }
}

describe('the room of a grant', () => {
  type Given = Awaited<ReturnType<typeof granted>>
  it.each<[string, (f: Given) => unknown, { started: number; room: boolean; waiting?: string }]>([
    ['nothing was tried', () => {}, { started: 0, room: true }],
    [
      'one is on its way, whoever started it',
      (f) => f.attempt({ by: 'person' }),
      { started: 0, room: false, waiting: 'attempt-1' },
    ],
    ['one was dropped', (f) => f.attempt({ dropped: true }), { started: 1, room: true }],
    [
      'the week is used up, dropped plans included',
      (f) => [f.attempt({ dropped: true }), f.attempt({ dropped: true, days: 6 })],
      { started: 2, room: false },
    ],
    [
      'one of the two is older than a week',
      (f) => [f.attempt({ dropped: true }), f.attempt({ dropped: true, days: 8 })],
      { started: 1, room: true },
    ],
    [
      'those of the person do not count',
      (f) => [f.attempt({ dropped: true, by: 'person' }), f.attempt({ dropped: true })],
      { started: 1, room: true },
    ],
    [
      'a new grant does not start the count again',
      (f) => {
        f.attempt({ dropped: true })
        f.attempt({ dropped: true })
        return f.policy()
      },
      { started: 2, room: false },
    ],
  ])('when %s', async (_, happens, { room, ...expected }) => {
    const f = await granted()
    await f.policy()
    await happens(f)
    const [pinned] = storedPolicy(f.store, f.repo)?.goals ?? []
    if (!pinned) throw new Error('no goal')
    const use = goalUseOf({ root: f.repo, store: f.store }, pinned, NOW)
    expect(use).toMatchObject({ goal: GOAL, limit: 2, ...expected })
    expect(roomFor(use)).toBe(room)
  })
})

describe('what stops a goal, said once with its reason', () => {
  type Given = Awaited<ReturnType<typeof granted>>
  it.each<[string, (f: Given) => unknown, string]>([
    ['its document changed', (f) => f.write({ gain: 'Smallest gain: 1' }), 'Somebody changed'],
    [
      'it was agreed again',
      async (f) => {
        f.write({ gain: 'Smallest gain: 1' })
        await f.invoke('goal', 'check', GOAL)
        const { code, err } = await f.invoke('goal', 'approve', GOAL)
        expect(code, err).toBe(0)
      },
      'It was agreed again after the grant.',
    ],
    [
      'its measure is bound to something else',
      (f) => f.bind('page-weight', 'command', 'echo 1 KB'),
      'Somebody changed how the measure is read, and nobody agreed that.',
    ],
    [
      'its number cannot be read',
      (f) => f.commit({ 'page-weight': 'heavy\n' }),
      'Its number could not be read, so nothing starts for it.',
    ],
    ['it is met', (f) => f.commit({ 'page-weight': '150 KB\n' }), 'Met. page-weight: 150 KB'],
    ['the person ended it', (f) => f.invoke('drop', GOAL, 'Enough.'), 'Enough.'],
  ])('when %s', async (_, happens, expected) => {
    const f = await granted()
    await f.policy()
    expect((await f.work()).work).toHaveLength(1)
    await happens(f)
    const { work, stops, notes } = await f.work(NOW + 2 * 3_600_000)
    expect(work).toEqual([])
    expect(stops).toHaveLength(1)
    expect(stops[0]?.text).toContain(expected)
    expect(notes).toEqual([`Goal ${GOAL}: ${stops[0]?.text}`])
    // The next pass gives the same cause, so nobody is told twice.
    expect((await f.work(NOW + 4 * 3_600_000)).stops[0]?.key).toBe(stops[0]?.key)
  })
})

describe('a grant', () => {
  it.each([
    ['an unknown goal', ['--goals', 'other=1'], 'other'],
    ['no number', ['--goals', GOAL], 'must be a positive whole number'],
    ['no point for the plan', ['--goals', `${GOAL}=1`, '--points', 'result'], 'spec'],
  ])('refuses %s', async (_, more, said) => {
    const f = await agreedGoal()
    const { code, err } = await f.invoke(
      ...['policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned', ...more],
    )
    expect(code).not.toBe(0)
    expect(err).toContain(said)
    expect(storedPolicy(f.store, f.repo)).toBeNull()
  })

  it('refuses one that nobody agreed, and one that is over', async () => {
    const f = await agreedGoal()
    const grant = (name: string) =>
      f.invoke(
        'policy',
        'grant',
        '--without-walls',
        '--points',
        'spec',
        '--until',
        'planned',
        '--goals',
        `${name}=1`,
      )
    await f.invoke('goal', 'start', 'fewer-errors', 'Fewer errors')
    expect(await grant('fewer-errors')).toMatchObject({
      code: 3,
      err: expect.stringContaining('fewer-errors is not agreed yet.'),
    })
    await f.invoke('drop', GOAL, 'Enough.')
    expect(await grant(GOAL)).toMatchObject({
      code: 3,
      err: expect.stringContaining(`${GOAL} is over`),
    })
  })

  it('says what is left of it, and one without goals says nothing', async () => {
    const f = await granted(3)
    await f.policy()
    f.attempt({ dropped: true })
    const line = `Goal ${GOAL}: 1 of 3 attempts started in seven days.`
    expect((await f.invoke('policy', 'show')).out).toContain(line)
    expect((await f.json('policy', 'show')).goals).toEqual([
      expect.objectContaining({ goal: GOAL, started: 1, limit: 3 }),
    ])
    await f.invoke('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned')
    expect((await f.invoke('policy', 'show')).out).not.toContain('Goal ')
    expect(await f.json('policy', 'show')).not.toHaveProperty('goals')
    expect(await f.work()).toEqual({ work: [], stops: [], notes: [] })
  })
})

it.each([
  ['after', undefined, ['signal', 'goal'], []],
  ['after', 'before', ['signal', 'goal'], ['signal']],
  ['before', undefined, ['goal', 'signal'], ['goal']],
  ['before', 'before', ['signal', 'goal'], ['signal', 'goal']],
])('puts goals %s the queue, with signals %s it', async (order, signals, sequence, beforeQueue) => {
  const f = await granted()
  await f.policy()
  expect((await f.invoke('config', 'set', 'queue-goals', order)).code).toBe(0)
  const { work } = await f.work()
  const signal = {
    signal: { source: 'errors', first: signals === 'before' },
    item: { id: 'E-1', title: '', body: '', url: '' },
  }
  const names = (entries: ReturnType<typeof inPlace>) =>
    entries.map((entry) => (entry.goal ? 'goal' : 'signal'))
  const placed = inPlace([signal, ...work])
  expect(names(placed)).toEqual(sequence)
  expect(names(placed.filter((entry) => !goesLast(entry)))).toEqual(beforeQueue)
})

it('reads a measure that fails once an hour, and starts again once it answers', async () => {
  const f = await granted()
  await f.policy()
  f.commit({ 'page-weight': 'heavy\n' })
  await f.work()
  const reads = () => f.events().filter(({ type }) => type === 'goal.read').length
  const once = reads()
  await f.work(NOW + 60_000)
  expect(reads()).toBe(once)
  await f.work(NOW + 2 * 3_600_000)
  expect(reads()).toBeGreaterThan(once)
  f.commit({ 'page-weight': '400 KB\n' })
  expect((await f.work(NOW + 2 * 3_600_000 + 60_000)).work).toHaveLength(1)
})
