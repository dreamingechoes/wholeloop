// wl next reads every run's phase and every initiative's slices to say what to do next (#139).
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { nextLine } from '../../src/release/release.js'
import { startingRollout } from '../../src/rollout/state.js'
import type { RunEvent } from '../../src/state/events.js'
import { projectRun } from '../../src/state/project.js'
import type { RunState } from '../../src/state/run-state.js'
import { formatNext, nextAction } from '../../src/status/next.js'
import { nextPayload } from '../../src/status/next-command.js'
import { formatRuns, statusRuns } from '../../src/status/runs.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

let clock = 0
const state = (slug: string, phase: RunState['phase'], extra: Partial<RunState> = {}): RunState =>
  ({
    id: `${slug}-id`,
    repo: '/work/blog',
    slug,
    kind: 'change',
    slices: null,
    partOf: null,
    phase,
    pr: null,
    merge: null,
    lastSession: null,
    updatedAt: new Date(Date.UTC(2026, 11, 8, 10, clock++)).toISOString(),
    ...extra,
  }) as RunState

const PR = { url: 'https://example.com/pull/7', number: 7 }
const MERGE = { commit: 'abcdef1234567890', at: '2026-12-08T10:00:00Z' }
const withSuccess = new Set(['reading-time-id'])
const next = (runs: RunState[]) =>
  formatNext(nextAction(runs, (candidate) => withSuccess.has(candidate.id)))

const newsletter = (extra: Partial<RunState> = {}) =>
  state('launch-newsletter', 'approved', {
    kind: 'initiative',
    slices: [
      { slug: 'signup-form', type: 'feat', delivers: 'Readers can subscribe from any post.' },
      { slug: 'confirm-email', type: 'feat', delivers: 'New subscribers confirm their address.' },
    ],
    ...extra,
  })
const slice = (slug: string, phase: RunState['phase'], extra: Partial<RunState> = {}) =>
  state(slug, phase, {
    partOf: { run: 'launch-newsletter-id', slug: 'launch-newsletter' },
    ...extra,
  })

describe('wl next', () => {
  it.each([
    [
      'a spec being planned',
      [state('trim-names', 'planning')],
      [
        'trim-names is being planned: finish its spec and ask the person to approve it.',
        '  wl plan approve trim-names',
      ],
    ],
    [
      'an approved spec',
      [state('trim-names', 'approved')],
      ['trim-names is approved and ready to build.', '  /wl-build trim-names'],
    ],
    [
      'a build',
      [state('trim-names', 'building')],
      ['trim-names is being built.', '  /wl-build trim-names'],
    ],
    [
      'a blocked build',
      [state('trim-names', 'blocked')],
      [
        'trim-names reached its attempt limit: the person decides how to go on.',
        '  /wl-build trim-names',
      ],
    ],
    [
      'a commit',
      [state('trim-names', 'committed')],
      ['trim-names is committed and needs its pull request.', '  wl pr trim-names'],
    ],
    [
      'a pull request in review',
      [state('trim-names', 'in review', { pr: PR })],
      [
        'trim-names is in review at https://example.com/pull/7: once the person merges it, record the merge.',
        '  wl release trim-names',
      ],
    ],
    [
      'a release waiting for a decision',
      [state('reading-time', 'released', { merge: MERGE })],
      [
        "reading-time is released, and its Success checks are waiting for the person's decision.",
        '  /wl-learn reading-time',
      ],
    ],
    [
      'a release with no Success',
      [state('trim-names', 'released', { merge: MERGE })],
      ['Nothing is in progress here.', '  /wl-plan <idea>'],
    ],
    [
      'the first slice',
      [newsletter()],
      [
        'Slice 1 of 2 of launch-newsletter is next: Readers can subscribe from any post.',
        '  /wl-plan --in launch-newsletter signup-form (feat): Readers can subscribe from any post.',
      ],
    ],
    ['nothing', [], ['Nothing is in progress here.', '  /wl-plan <idea>']],
  ])('names %s', (_, runs, lines) => {
    expect(next(runs as RunState[])).toBe(lines.join('\n'))
  })

  it('finishes work in progress before review, the oldest first, and counts the rest', () => {
    const runs = [
      state('older-review', 'in review', { pr: PR }),
      state('first-build', 'building'),
      state('second-build', 'approved'),
      state('third-build', 'committed'),
    ]
    expect(next(runs)).toBe(
      [
        'first-build is being built.',
        '  /wl-build first-build',
        '2 more in progress: wl status lists them.',
      ].join('\n'),
    )
  })

  it('waits for a slice to be merged before naming the next one', () => {
    const inReview = [newsletter(), slice('signup-form', 'in review', { pr: PR })]
    expect(next(inReview)).toContain('  wl release signup-form')
    const merged = [newsletter(), slice('signup-form', 'learned', { merge: MERGE })]
    expect(next(merged)).toBe(
      [
        'Slice 2 of 2 of launch-newsletter is next: New subscribers confirm their address.',
        '  /wl-plan --in launch-newsletter confirm-email (feat): New subscribers confirm their address.',
      ].join('\n'),
    )
    const done = [
      newsletter(),
      slice('signup-form', 'learned', { merge: MERGE }),
      slice('confirm-email', 'released', { merge: MERGE }),
    ]
    expect(next(done)).toBe(['Nothing is in progress here.', '  /wl-plan <idea>'].join('\n'))
  })

  it('says Follow it now only for actions that need nothing from the person, with chain on (#154)', () => {
    const cases: [RunState[], boolean][] = [
      [[state('trim-names', 'approved')], true],
      [[state('trim-names', 'building')], true],
      [[state('trim-names', 'committed')], true],
      [[newsletter()], true],
      [[state('trim-names', 'planning')], false],
      [[state('trim-names', 'go')], true],
      [[state('trim-names', 'framing')], false],
      [[state('trim-names', 'on hold')], false],
      [[state('trim-names', 'briefed')], false],
      [[state('trim-names', 'go', { ended: { at: '2026-12-01T10:00:00.000Z' } })], false],
      [[state('trim-names', 'approved', { ended: { at: '2026-12-01T10:00:00.000Z' } })], false],
      [[state('trim-names', 'blocked')], false],
      [[state('trim-names', 'in review', { pr: PR })], false],
      [[state('reading-time', 'released', { merge: MERGE })], false],
      [[], false],
    ]
    for (const [runs, ready] of cases) {
      const action = nextAction(runs, (candidate) => withSuccess.has(candidate.id))
      expect(formatNext(action, true).endsWith('\nFollow it now.')).toBe(ready)
      expect(formatNext(action, false)).not.toContain('Follow it now.')
    }
    expect(
      formatNext(
        nextAction([newsletter()], () => false),
        true,
      ),
    ).toBe(
      [
        'Slice 1 of 2 of launch-newsletter is next: Readers can subscribe from any post.',
        '  /wl-plan --in launch-newsletter signup-form (feat): Readers can subscribe from any post.',
        'Follow it now.',
      ].join('\n'),
    )
  })

  it('looks only at the most recent run of each slug (#149)', () => {
    const runs = [
      state('trim-names', 'in review', { id: 'old', pr: PR }),
      state('trim-names', 'learned', { id: 'new', merge: MERGE }),
    ]
    expect(next(runs)).toBe(['Nothing is in progress here.', '  /wl-plan <idea>'].join('\n'))
    expect(next([state('trim-names', 'closed', { pr: PR })])).toContain('Nothing is in progress')
  })

  it('prints wholeloop/next@1 with --json', async () => {
    const io = memoryIo(tempRepo(), { WHOLELOOP_HOME: tempDir() })
    expect(await run(['next', '--json'], io)).toBe(0)
    expect(JSON.parse(io.stdout.join('\n'))).toEqual({
      schema: 'wholeloop/next@1',
      kind: 'idea',
      slug: null,
      text: 'Nothing is in progress here.',
      command: '/wl-plan <idea>',
      skill: 'wl-plan',
      args: '<idea>',
      more: 0,
      followNow: false,
    })
  })

  it('shows an initiative as done once every slice is merged (#154)', () => {
    const initiative = newsletter()
    const slice = (slug: string, merged: boolean) =>
      state(slug, merged ? 'learned' : 'in review', {
        partOf: { run: initiative.id, slug: initiative.slug },
        ...(merged ? { merge: MERGE } : { pr: PR }),
      })
    const phase = (runs: RunState[]) =>
      statusRuns(runs, () => true).find((run) => run.id === initiative.id)?.phase
    expect(phase([initiative, slice('signup-form', true), slice('confirm-email', false)])).toBe(
      'approved',
    )
    const done = [initiative, slice('signup-form', true), slice('confirm-email', true)]
    expect(phase(done)).toBe('done')
    expect(
      formatRuns(
        statusRuns(done, () => true),
        false,
      ).split('\n')[0],
    ).toMatch(/^launch-newsletter {2}done {5}initiative, 2 of 2 slices merged \(for \d+d \d+h\)$/)
  })
})

describe('ready slices beside other work (#167)', () => {
  // The second slice needs none of the others, so it is ready while the first is under way.
  const parallel = (extra: Partial<RunState> = {}) =>
    newsletter({
      slices: [
        { slug: 'signup-form', type: 'feat', delivers: 'Readers can subscribe from any post.' },
        {
          slug: 'confirm-email',
          type: 'feat',
          delivers: 'New subscribers confirm their address.',
          after: [],
        },
      ],
      ...extra,
    })
  const CONFIRM =
    '/wl-plan --in launch-newsletter confirm-email (feat): New subscribers confirm their address.'

  it('lists a ready slice after the one being planned', () => {
    expect(next([parallel(), slice('signup-form', 'planning')])).toBe(
      [
        'signup-form is being planned: finish its spec and ask the person to approve it.',
        '  wl plan approve signup-form',
        'Slice 2 of 2 of launch-newsletter is next: New subscribers confirm their address.',
        `  ${CONFIRM}`,
        'Each can run in its own session.',
      ].join('\n'),
    )
  })

  it.each([
    ['a build', state('trim-names', 'building'), 'build', true],
    ['a pull request', state('trim-names', 'committed'), 'pr', true],
    ['a release', state('trim-names', 'in review', { pr: PR }), 'release', false],
    ['a learn decision', state('reading-time', 'released', { merge: MERGE }), 'learn', false],
  ])('lists every ready slice after %s, in --json too', (_, first, kind, follow) => {
    const result = nextAction([parallel(), first], (run) => withSuccess.has(run.id))
    expect(nextPayload(result, true)).toMatchObject({
      kind,
      followNow: follow,
      more: 0,
      also: [
        {
          slug: 'signup-form',
          command:
            '/wl-plan --in launch-newsletter signup-form (feat): Readers can subscribe from any post.',
        },
        { slug: 'confirm-email', command: CONFIRM },
      ],
    })
    expect(formatNext(result, true).split('\n').slice(-2)).toEqual(
      follow
        ? ['Each can run in its own session.', 'Follow it now.']
        : [`  ${CONFIRM}`, 'Each can run in its own session.'],
    )
  })

  it('adds nothing when no slice is ready', () => {
    const result = nextAction([state('trim-names', 'building')], () => false)
    expect(nextPayload(result, true)).not.toHaveProperty('also')
  })
})

describe('work held by another session (#168)', () => {
  const HERE = { client: 'claude', id: 'session-here' }
  const THERE = { client: 'claude', id: 'session-there' }
  const result = (
    phase: RunState['phase'],
    lastSession: typeof HERE | null,
    current: typeof HERE | null = HERE,
  ) => nextAction([state('trim-names', phase, { lastSession })], () => false, current)

  it.each([
    ['building', THERE, HERE, 'trim-names is being built in another session.', false],
    ['building', HERE, HERE, 'trim-names is being built.', true],
    ['building', null, HERE, 'trim-names is being built.', true],
    ['building', THERE, null, 'trim-names is being built.', true],
    [
      'blocked',
      THERE,
      HERE,
      'trim-names reached its attempt limit in another session: the person decides how to go on.',
      false,
    ],
    [
      'approved',
      THERE,
      HERE,
      'trim-names was approved in another session and is ready to build.',
      false,
    ],
    [
      'committed',
      THERE,
      HERE,
      'trim-names was committed in another session and needs its pull request.',
      false,
    ],
    ['planning', THERE, HERE, 'trim-names is being planned in another session.', false],
  ] as const)('a run %s from %o, seen from %o', (phase, last, current, text, follow) => {
    const next = result(phase, last, current)
    expect(next.action.text).toBe(text)
    expect(formatNext(next, true).endsWith('Follow it now.')).toBe(follow)
    // The command stays, so the person can still continue the work here.
    expect(next.action.command).toBe(
      phase === 'committed'
        ? 'wl pr trim-names'
        : phase === 'planning'
          ? 'wl plan approve trim-names'
          : '/wl-build trim-names',
    )
  })

  // Its release is not work that a session holds, so every one of them can offer it (#454).
  const rollout = (due: 'observe' | 'decide' | 'complete') =>
    ({ ...startingRollout('flag.newsletter'), due }) as RunState['rollout']
  const checkpoints = (ready: boolean) =>
    ({
      days: [7],
      history: [],
      next: { day: 7, due: '2099-12-15T10:00:00.000Z', ready },
    }) as unknown as RunState['checkpoints']
  const PLAN = 'wl plan approve launch-newsletter'
  it.each<[string, Partial<RunState>, string | null, string, boolean]>([
    [
      'its first exposure',
      { rollout: rollout('observe') },
      'launch-newsletter rollout: flag.newsletter at unavailable, read exposure.',
      '/wl-rollout launch-newsletter',
      true,
    ],
    [
      'a decision on its rollout',
      { rollout: rollout('decide') },
      'launch-newsletter rollout: flag.newsletter at unavailable, widen, hold or roll back.',
      '/wl-rollout launch-newsletter',
      false,
    ],
    [
      'a due checkpoint and the decision on it',
      { rollout: rollout('complete'), checkpoints: checkpoints(true) },
      'launch-newsletter: Checkpoint D+7 is due 2099-12-15.',
      '/wl-learn launch-newsletter',
      true,
    ],
    [
      'the decision on a scope',
      { scopeOf: { run: 'reader-news-id', slug: 'reader-news' } },
      "launch-newsletter is released, and waits for the person's decision.",
      '/wl-learn launch-newsletter',
      false,
    ],
    ['its PRD', { phase: 'planning', slices: null }, null, PLAN, false],
  ])('an initiative that waits for %s', (_, extra, text, command, follow) => {
    const seen = (current: typeof HERE | null) => {
      const initiative = newsletter({ lastSession: THERE, ...extra })
      const parent = extra.scopeOf ? { partOf: extra.scopeOf } : {}
      const slices = ['signup-form', 'confirm-email'].map((slug) =>
        slice(slug, 'learned', { merge: MERGE, ...parent } as Partial<RunState>),
      )
      return nextAction([initiative, ...slices], () => false, current)
    }
    const [approver, other, terminal] = [seen(THERE), seen(HERE), seen(null)]
    expect(approver.action.command).toBe(command)
    expect(terminal.action).toEqual(approver.action)
    if (text === null) {
      expect(other.action).toMatchObject({
        text: 'launch-newsletter is being planned in another session.',
        command,
        otherSession: true,
        ready: false,
      })
      return
    }
    expect(approver.action).toMatchObject({ text, ready: follow })
    expect(other.action).toEqual(approver.action)
    expect(other.elsewhere).toEqual([])
  })

  it('says so in --json', () => {
    expect(nextPayload(result('building', THERE), true)).toMatchObject({
      otherSession: true,
      followNow: false,
    })
    expect(nextPayload(result('building', HERE), true)).not.toHaveProperty('otherSession')
  })

  it.each([
    [HERE, 'reading-time'],
    [null, 'reading-time'],
    [THERE, 'trim-names'],
  ] as const)(
    'leads with work this session can do when the decision is from %o',
    (session, slug) => {
      const next = nextAction(
        [
          state('trim-names', 'building', { lastSession: THERE }),
          state('reading-time', 'released', { lastSession: session }),
        ],
        () => true,
        HERE,
      )
      expect(next.action.slug).toBe(slug)
      expect(formatNext(next, true).split('\n')).toEqual(
        session === THERE
          ? [
              'trim-names is being built in another session.',
              '  /wl-build trim-names',
              'In other sessions:',
              'reading-time is waiting for its decision in another session.',
              '  /wl-learn reading-time',
            ]
          : [
              "reading-time is released, and its Success checks are waiting for the person's decision.",
              '  /wl-learn reading-time',
              'In other sessions:',
              'trim-names is being built in another session.',
              '  /wl-build trim-names',
            ],
      )
      expect(nextPayload(next, true)).toMatchObject({
        followNow: false,
        elsewhere: [
          { slug: 'trim-names', command: '/wl-build trim-names' },
          ...(session === THERE
            ? [{ slug: 'reading-time', command: '/wl-learn reading-time' }]
            : []),
        ],
      })
    },
  )

  it('keeps the learn command when another session holds the decision', () => {
    const next = nextAction(
      [state('reading-time', 'released', { lastSession: THERE })],
      () => true,
      HERE,
    )
    expect(formatNext(next, true)).toBe(
      'reading-time is waiting for its decision in another session.\n  /wl-learn reading-time',
    )
    expect(nextPayload(next, true)).toMatchObject({ otherSession: true, followNow: false })
    expect(nextPayload(result('building', HERE), true)).toEqual({
      kind: 'build',
      slug: 'trim-names',
      text: 'trim-names is being built.',
      command: '/wl-build trim-names',
      skill: 'wl-build',
      args: 'trim-names',
      more: 0,
      followNow: true,
    })
  })

  it('offers a ready slice ahead of a pull request held elsewhere', () => {
    const next = nextAction(
      [newsletter(), state('trim-names', 'in review', { pr: PR, lastSession: THERE })],
      () => false,
      HERE,
    )
    expect(next.action.slug).toBe('signup-form')
    expect(formatNext(next, true).split('\n').slice(-4)).toEqual([
      'Follow it now.',
      'In other sessions:',
      `trim-names is in review in another session at ${PR.url}: once the person merges it, record the merge.`,
      '  wl release trim-names',
    ])
  })

  it('names a refused rehearsal for a pull request held elsewhere (#269)', () => {
    const next = nextAction(
      [state('trim-names', 'in review', { pr: PR, lastSession: THERE, unrehearsed: 'protected' })],
      () => false,
      HERE,
    )
    expect(formatNext(next, true)).toContain(
      `trim-names is in review in another session at ${PR.url}: its Success checks were not rehearsed, because the preview requires authentication, so tell the person to check them on the preview; once the person merges it, record the merge.`,
    )
  })

  it('takes the session from the latest event', () => {
    expect(
      projectRun([
        {
          type: 'plan.started',
          run: 'r',
          repo: '/work/blog',
          slug: 'trim-names',
          at: '2026-12-08T10:00:00Z',
          session: THERE,
        },
        {
          type: 'plan.approved',
          run: 'r',
          repo: '/work/blog',
          at: '2026-12-08T10:01:00Z',
          hash: 'h',
          session: HERE,
        },
      ] as RunEvent[])?.lastSession,
    ).toEqual(HERE)
  })
})

describe('the release of a slice', () => {
  it('ends with wl next, while other runs keep their step', () => {
    expect(
      nextLine({
        slug: 'signup-form',
        lesson: null,
        partOf: { run: 'r', slug: 'launch-newsletter' },
      }),
    ).toBe('Next: wl next')
    // With chain on, the agent follows it in the same turn (#140).
    const partOf = { run: 'r', slug: 'launch-newsletter' }
    expect(nextLine({ slug: 'signup-form', lesson: null, partOf }, true)).toBe(
      'Next: wl next, and follow it now.',
    )
    expect(nextLine({ slug: 'trim-names', lesson: null, partOf: null })).toBe(
      'Next: once the change has had time to show its effect, /wl-learn trim-names',
    )
  })
})
