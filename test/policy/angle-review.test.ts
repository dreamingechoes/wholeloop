// Which review by angles a policy counts, and every one that authorizes nothing.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadRun } from '../../src/build/context.js'
import { reviewedTree } from '../../src/policy/decision.js'
import { activePolicy, type Policy, policyForRun } from '../../src/policy/policy.js'
import type { RunState } from '../../src/state/run-state.js'
import { repeatFixture } from '../helpers/temp.js'
import { told } from '../review/angles-fixture.js'
import { eventsOf, type Fixture, grant } from '../run/recovery-fixture.js'
import { ready } from '../run/review-fixture.js'

const POINTS = ['--points', 'spec,result,ready', '--attempts', '3', '--hours', '1']
const set = (f: Fixture, key: string, value: string) =>
  f.invoke(['config', 'set', key, value, '--user'])

/** A draft whose angles reached 10, under a policy that counts them, and no word of the person. */
const draft = repeatFixture(
  async () => {
    const { f, slug } = await ready()
    await set(f, 'review-minimum', '10')
    await set(f, 'review-angles', 'correctness,tests')
    await grant(f, 'draft', ...POINTS, '--review', 'angles')
    // Every case needs this draft, so a run that did not reach it says why here.
    const { result } = await f.invoke(['run', slug], told({}))
    expect(result.stop, JSON.stringify(result.stop)).toMatchObject({ reason: 'endpoint' })
    writeFileSync(f.log, '')
    return { f, slug }
  },
  ({ f }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)

describe('a review by angles under a policy', () => {
  let f: Fixture
  let context: ReturnType<typeof loadRun>
  let policy: Policy
  beforeAll(async () => {
    const made = await draft()
    f = made.f
    context = loadRun({ cwd: f.root, env: f.environment() } as never, made.slug, '')
    policy = activePolicy(f.store, f.root)
  })
  const decide = (
    change: (run: RunState) => void = () => {},
    { by = policy, tree = context.run.committedTree ?? '' } = {},
  ) => {
    const run = structuredClone(context.run)
    change(run)
    return reviewedTree({ ...context, run }, tree, by, f.environment())
  }
  const gate = (run: RunState) => {
    const last = run.gate?.reviews.at(-1)
    if (!run.gate || !last) throw new Error('Expected a review.')
    return { ...run.gate, last, whole: run.gate }
  }

  it('says the scores, the minimum and that nobody read it', () => {
    expect(decide()).toEqual({
      angles: [10, 10],
      evidence: `Review by angles 10, 10, minimum 10. No person read the change. Passing attempt 1 for tree ${context.run.committedTree}.`,
    })
  })

  it.each<[string, (run: RunState) => void, string]>([
    [
      'below the minimum',
      (run) => {
        gate(run).last.passed = false
      },
      'No review by angles reached its minimum',
    ],
    [
      'that is not there, as after one that was not complete',
      (run) => {
        gate(run).whole.reviews = []
      },
      'No review by angles reached its minimum',
    ],
    [
      'of other files',
      (run) => {
        gate(run).last.tree = context.run.base ?? ''
      },
      'No review by angles reached its minimum',
    ],
    [
      'that the person accepted below the minimum',
      (run) => {
        const { last, whole } = gate(run)
        last.passed = false
        const { tree, review } = last
        whole.accepted = { tree, review, note: 'It is fine.', at: '2026-12-01T10:00:00Z' }
      },
      'The person accepted what its review left open',
    ],
    [
      'of a build that started with less',
      (run) => {
        gate(run).whole.minimum = 6
      },
      'started with a lower minimum',
    ],
    [
      'of a build that started with fewer angles',
      (run) => {
        gate(run).whole.angles.pop()
      },
      'started with a lower minimum, or fewer angles',
    ],
    [
      'of a build without a minimum',
      (run) => {
        delete run.gate
      },
      'started without a minimum',
    ],
    [
      'after a check that failed',
      (run) => {
        if (run.lastCheck) run.lastCheck.passed = false
      },
      'needs passing checks and verified criteria',
    ],
    [
      'when the person found something in the same files',
      (run) => {
        const tree = run.committedTree ?? ''
        run.review = { tree, findings: ['A tab stays.'], heard: 'yes', at: '' } as never
      },
      'needs a recorded review with no open finding',
    ],
  ])('counts nothing %s', (_name, change, problem) => {
    expect(() => decide(change)).toThrow(problem)
  })

  it('needs the person when the grant does not say angles', () => {
    const { review: _review, ...by } = policy
    expect(() => decide(undefined, { by })).toThrow(/no open finding\.$/)
  })

  describe('of a change that alters how it is checked', () => {
    const altered = [{ path: 'Makefile', reason: 'test runs something else', checks: ['test'] }]
    const change = (run: RunState) => {
      if (run.lastCheck) run.lastCheck.altered = altered
    }
    const LINE = 'Makefile: test runs something else (test)'

    it('counts only when the grant says so', () => {
      expect(() => decide(change)).toThrow(
        `The change alters how it is checked: ${LINE}. A policy accepts that only with --check-changes.`,
      )
      const by = { ...policy, checkChanges: true as const }
      expect(decide(change, { by }).evidence).toContain(
        `The policy accepted that the change alters how it is checked: ${LINE}.`,
      )
    })

    it('says the same of a check with another command', () => {
      const other = (run: RunState) => {
        if (run.lastCheck) run.lastCheck.checksChanged = ['test runs npm test, not make test']
      }
      expect(() => decide(other)).toThrow('test runs npm test, not make test')
    })

    it('says the same of files that Git ignores, when nobody knows whether the change needs them', () => {
      const other = (run: RunState) => {
        if (run.lastCheck)
          run.lastCheck.ignored = { files: ['lib/words.js'], count: 1, needed: false }
      }
      expect(() => decide(other)).toThrow('Git ignores lib/words.js, new since the build started.')
    })

    it('does not count once the person looked at the same files', () => {
      const reviewed = (run: RunState) => {
        change(run)
        run.review = { tree: run.committedTree ?? '', findings: [], heard: 'yes', at: '' } as never
      }
      expect(decide(reviewed).evidence).toContain('clear review')
    })
  })

  it('lets a build that asked for more through', () => {
    const { review } = policy
    if (!review) throw new Error('Expected a grant of the angles.')
    const angles = review.angles.map(({ angle }) => ({ angle, minimum: 8 }))
    expect(decide(undefined, { by: { ...policy, review: { ...review, minimum: 8, angles } } }))
      // The scores say what happened, and not what the grant asked for.
      .toMatchObject({ angles: [10, 10] })
  })
})

it.each([
  ['a lower minimum', 'review-minimum', '9'],
  ['no minimum', 'review-minimum', 'none'],
  ['fewer angles', 'review-angles', 'tests'],
  ['a lower minimum for one angle', 'review.tests.minimum', '3'],
])('stops counting after %s, until there is a new grant', async (_name, key, value) => {
  const { f, slug } = await draft()
  await grant(f, 'ready', ...POINTS, '--review', 'angles')
  await set(f, key, value)
  expect(await f.text(['policy', 'show'])).toContain('are lower than when the policy was granted')
  const { result } = await f.invoke(['run', slug], told({}))
  expect(result).toMatchObject({ endpoint: 'draft', stop: { reason: 'person' } })
  expect(result.stop.message).toContain('until there is a new grant')
  const ready = await f.invoke(['pr', slug, '--ready', '--by', 'policy'])
  expect(ready.code).toBe(3)
  expect(eventsOf(f).some(({ type }) => type === 'pr.ready')).toBe(false)
})

it('goes on when the settings ask for more than the grant', async () => {
  const { f } = await draft()
  await set(f, 'review-minimum', '8')
  await grant(f, 'ready', ...POINTS, '--review', 'angles')
  await set(f, 'review-minimum', '10')
  await set(f, 'review-angles', 'correctness,tests,security')
  expect(await f.text(['policy', 'show'])).not.toContain('are lower')
})

it('is granted only with a minimum and for a point that needs a review', async () => {
  const { f } = await ready()
  const start = ['policy', 'grant', '--without-walls', '--until', 'ready']
  const angles = ['--review', 'angles']
  const none = await f.invoke([...start, '--points', 'spec,ready', ...angles])
  expect(none).toMatchObject({ code: 3 })
  expect(none.result.next).toContain('wl config set review-minimum 10')
  await set(f, 'review-minimum', '10')
  expect((await f.invoke([...start, '--points', 'spec', ...angles])).code).toBe(2)
  const changes = [...start, '--points', 'spec,ready', '--check-changes']
  expect(await f.invoke(changes)).toMatchObject({ code: 2 })
  expect(await f.text([...changes, ...angles])).toContain(
    'A change that alters how it is checked: the policy accepts it after its review',
  )
  expect((await f.invoke([...start, '--points', 'ready', '--review', 'anybody'])).code).toBe(2)
  const text = await f.text([...start, '--points', 'spec,result,ready', ...angles])
  expect(text).toContain('A review by angles counts for result and ready: 4 angles, minimum 10.')
  expect(text).toContain('Nobody reads a change before it is ready. Merging it is yours.')
  expect(text).toContain('A change that alters how it is checked waits for you.')
  const person = await f.text([...start, '--points', 'spec,ready', '--review', 'person'])
  expect(person).not.toContain('by angles')
  expect(activePolicy(f.store, f.root).review).toBeUndefined()
})

it('goes no further than the rest of the grant', async () => {
  const { f, slug } = await draft()
  await grant(f, 'ready', ...POINTS, '--review', 'angles', '--forbid', 'titles.js')
  const refused = await f.invoke(['pr', slug, '--ready', '--by', 'policy'])
  expect(refused).toMatchObject({ code: 3 })
  expect(refused.result.message).toContain('does not allow changes to titles.js')
  const upkeep = policyForRun(activePolicy(f.store, f.root), { maintenance: {} as never })
  expect(upkeep).toMatchObject({ until: 'draft', points: ['spec', 'result'] })
})

it('leaves the approval of the repository with the person', async () => {
  const { f } = await draft()
  writeFileSync(join(f.root, 'AGENTS.md'), 'Approvals: `spec-and-result`\n')
  const text = await f.text(['policy', 'show'])
  expect(text).toMatch(/result: not delegated, AGENTS\.md sets approvals to spec-and-result/)
})
