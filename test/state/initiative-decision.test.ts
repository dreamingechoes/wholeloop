// An initiative without checkpoints has nothing with a date to ask for its last decision (#462).
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { startingRollout } from '../../src/rollout/state.js'
import type { RunState } from '../../src/state/run-state.js'
import { appendEvent, writeRunFile } from '../../src/state/store.js'
import { nextAction } from '../../src/status/next.js'
import { formatRuns, statusRuns } from '../../src/status/runs.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const HERE = { client: 'claude', id: 'here' }
const THERE = { client: 'claude', id: 'there' }
const MERGE = { commit: 'abcdef1234567890', at: '2026-12-08T10:00:00Z' }
const base = {
  repo: '/work/blog',
  slices: null,
  partOf: null,
  phase: 'approved',
  pr: null,
  merge: null,
  learned: null,
  lastSession: THERE,
  updatedAt: '2026-12-08T10:00:00.000Z',
}
const SLICES = [
  { slug: 'signup-form', type: 'feat', delivers: 'Readers can subscribe from any post.' },
  { slug: 'confirm-email', type: 'feat', delivers: 'New subscribers confirm their address.' },
] satisfies RunState['slices']
const initiative = (extra: Partial<RunState>) =>
  ({
    ...base,
    id: 'launch-id',
    slug: 'launch-newsletter',
    kind: 'initiative',
    slices: SLICES,
    ...extra,
  }) as RunState
const slices = (extra: Partial<RunState>) =>
  SLICES.map(
    ({ slug }) =>
      ({
        ...base,
        id: `${slug}-id`,
        slug,
        kind: 'change',
        partOf: { run: 'launch-id', slug: 'launch-newsletter' },
        ...extra,
      }) as RunState,
  )
const MERGED = { phase: 'learned', merge: MERGE } as Partial<RunState>
const rollout = (due: 'observe' | 'complete') =>
  ({ ...startingRollout('flag.newsletter'), due }) as RunState['rollout']
const checkpoints = {
  history: [],
  next: { day: 7, due: '2026-12-15T10:00:00.000Z', ready: false },
} as unknown as RunState['checkpoints']
const scopes = [
  { slug: 'reading', slices: ['signup-form'] },
  { slug: 'mailing', slices: ['confirm-email'] },
] as unknown as RunState['scopes']

it.each<[string, Partial<RunState>, Partial<RunState>, boolean, boolean]>([
  ['its rollout complete', { rollout: rollout('complete') }, MERGED, false, true],
  ['a rollout in progress', { rollout: rollout('observe') }, MERGED, true, false],
  ['a pending checkpoint', { rollout: rollout('complete'), checkpoints }, MERGED, true, false],
  ['only a Success section', {}, MERGED, true, true],
  ['neither a rollout nor Success', {}, MERGED, false, false],
  ['scopes', { scopes }, MERGED, true, false],
  [
    'its decision taken',
    {
      phase: 'learned',
      rollout: rollout('complete'),
      learned: { decision: 'keep' } as RunState['learned'],
    },
    MERGED,
    true,
    false,
  ],
  ['a slice still open', { rollout: rollout('complete') }, { phase: 'in review' }, true, false],
  ['every slice dropped', {}, { phase: 'dropped' }, true, false],
])('an initiative with %s', (_, extra, slice, success, due) => {
  const runs = [initiative(extra), ...slices(slice)]
  const hasSuccess = (candidate: RunState) => candidate.id === 'launch-id' && success
  const actions = [THERE, HERE, null].map((session) => nextAction(runs, hasSuccess, session).action)
  const step = {
    kind: 'learn',
    slug: 'launch-newsletter',
    text: "launch-newsletter is released, and waits for the person's decision.",
    command: '/wl-learn launch-newsletter',
    ready: false,
  }
  // The same from the session that approved it, from another one and from a terminal.
  for (const action of actions)
    if (due) expect(action).toMatchObject(step)
    else expect(action.text).not.toContain("waits for the person's decision")

  const shown = statusRuns(runs, () => true, hasSuccess)
  expect(shown[0]?.decisionDue).toBe(due ? true : undefined)
  const text = formatRuns(shown, false)
  if (due) {
    expect(shown[0]?.phase).toBe('released')
    expect(text).toMatch(/^Waiting for your answer or decision\n {2}launch-newsletter {2}released/)
    expect(text).toContain('waits for your decision: /wl-learn launch-newsletter')
  } else expect(text).not.toContain('waits for your decision')
})

it('reads the approved initiative from the store, and ends with the decision', async () => {
  const root = tempRepo()
  const store = tempDir()
  const env = { WHOLELOOP_HOME: store }
  const id = 'launch-newsletter-abc123'
  const slice = 'signup-form-abc123'
  appendEvent(store, id, root, {
    type: 'plan.started',
    slug: 'launch-newsletter',
    kind: 'initiative',
  })
  appendEvent(store, id, root, {
    type: 'plan.approved',
    hash: 'a'.repeat(64),
    slices: SLICES.slice(0, 1),
  })
  writeRunFile(
    store,
    id,
    'initiative.md',
    '# Launch\n\n## Success\n- [ ] Readers subscribe — checked by the person\n',
  )
  appendEvent(store, slice, root, {
    type: 'plan.started',
    slug: 'signup-form',
    partOf: { run: id, slug: 'launch-newsletter' },
  })
  appendEvent(store, slice, root, {
    type: 'pr.merged',
    url: 'https://example.com/pull/7',
    number: 7,
    commit: MERGE.commit,
    mergedAt: MERGE.at,
  })
  const shown = async (...args: string[]) => {
    const io = memoryIo(root, env)
    expect(await run(args, io), io.stderr.join('\n')).toBe(0)
    return io.stdout.join('\n')
  }
  const waiting = async () => {
    const { runs } = JSON.parse(await shown('status', '--json')) as { runs: RunState[] }
    return runs.find((candidate) => candidate.id === id)
  }
  expect(await shown('next')).toContain('/wl-learn launch-newsletter')
  expect(await waiting()).toMatchObject({ phase: 'released', group: 'waiting', decisionDue: true })
  await shown(
    'learn',
    'launch-newsletter',
    '--decision',
    'keep',
    '--note',
    'Not checked: the form is new.',
  )
  expect(await shown('next')).not.toContain('launch-newsletter')
  expect(await waiting()).not.toHaveProperty('decisionDue')
})
