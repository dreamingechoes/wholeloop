// Recurring patterns across recorded runs become lessons with their evidence (#91).
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findLessons, formatLessons, lessonCounts } from '../../src/learn/lessons.js'
import type { RunState } from '../../src/state/run-state.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const build = (slug: string, extra: Partial<RunState> = {}): RunState =>
  ({
    slug,
    branch: `feat/${slug}`,
    phase: 'committed',
    history: [{ followUp: 0, attempt: 1, passed: true, failing: [] }],
    baseline: { passed: true, checks: [] },
    lastCheck: null,
    followUp: 0,
    updates: 0,
    notes: [],
    ...extra,
  }) as RunState

const failedFirst = (slug: string, failing: string[]) =>
  build(slug, {
    history: [
      { followUp: 0, attempt: 1, passed: false, failing },
      { followUp: 0, attempt: 2, passed: true, failing: [] },
    ],
  })

const decided = (slug: string, decision: string, note: string | null = null) =>
  build(slug, { phase: 'learned', learned: { decision, note } })

const unverified = (slug: string) =>
  build(slug, {
    lastCheck: {
      attempt: 1,
      passed: true,
      tree: 't',
      checks: [],
      criteria: [
        {
          text: 'x',
          status: 'unverified',
          evidence: 'the checks do not list passing tests by name, so test "x" cannot be confirmed',
        },
      ],
    },
  })

describe('findLessons', () => {
  it.each<[string, RunState[], string[]]>([
    ['nothing recurring', [build('a'), build('b')], []],
    ['a check failing first in one build only', [failedFirst('a', ['lint']), build('b')], []],
    [
      'a check failing first in two builds, criteria aside',
      [failedFirst('a', ['lint', 'criterion 1']), failedFirst('b', ['lint']), build('c')],
      ['first-attempt'],
    ],
    [
      'test criteria unverified in two builds',
      [unverified('a'), unverified('b')],
      ['unverified-tests'],
    ],
    [
      'builds out of attempts or with follow-ups',
      [build('a', { phase: 'blocked' }), build('b', { followUp: 1 })],
      ['out-of-attempts'],
    ],
    [
      'follow-ups that only brought the base in (#247)',
      [build('a', { followUp: 1, updates: 1 }), build('b', { followUp: 2, updates: 2 })],
      [],
    ],
    [
      'a base failing before two builds',
      [
        build('a', {
          baseline: { passed: false, checks: [{ name: 'test', passed: false }] } as never,
        }),
        build('b', {
          baseline: { passed: false, checks: [{ name: 'test', passed: false }] } as never,
        }),
      ],
      ['failing-base'],
    ],
    [
      'runs that never started a build',
      [build('a', { branch: null }), failedFirst('b', ['lint'])],
      [],
    ],
    [
      'criteria failing first in two builds while the checks passed',
      [failedFirst('a', ['criterion 1', 'criterion 2']), failedFirst('b', ['criterion 3'])],
      ['first-attempt-criteria'],
    ],
    [
      'criteria failing first in one build only',
      [failedFirst('a', ['criterion 1']), build('b')],
      [],
    ],
    [
      'criteria failing first next to a failing check, left to the check',
      [failedFirst('a', ['lint', 'criterion 1']), failedFirst('b', ['criterion 1'])],
      [],
    ],
    [
      'two changes sent back after release',
      [decided('a', 'iterate', 'too close'), decided('b', 'remove')],
      ['sent-back'],
    ],
    [
      'one change sent back and one kept',
      [decided('a', 'iterate', 'too close'), decided('b', 'keep')],
      [],
    ],
  ])('%s', (_name, runs, patterns) => {
    expect(findLessons(runs).map((lesson) => lesson.pattern)).toEqual(patterns)
  })

  it('names the evidence and a suggestion, on exact text', () => {
    const lessons = findLessons([
      failedFirst('a', ['lint']),
      failedFirst('b', ['lint']),
      build('c'),
    ])
    expect(formatLessons(lessons, { builds: 3, decisions: 0 }, 'in this repository')).toBe(
      [
        'Lessons from 3 builds in this repository:',
        '- The check lint failed on the first attempt in 2 of 3 builds. (a, b) [first-attempt:lint]',
        '  Suggestion: Run lint while implementing, before wl check --for, so no attempt is spent on it. If it is slow, a quicker check for the same rule would help.',
        'Nothing was changed: act on a lesson only if it helps.',
      ].join('\n'),
    )
  })

  it("shows the person's reasons for changes sent back, on exact text", () => {
    const runs = [
      decided('a', 'iterate', 'The export drops the last row.'),
      decided('b', 'remove'),
      decided('c', 'keep'),
    ]
    expect(
      formatLessons(findLessons(runs), { builds: 3, decisions: 3 }, 'in this repository'),
    ).toBe(
      [
        'Lessons from 3 builds in this repository:',
        '- 2 of 3 changes were sent back after release. (a, b) [sent-back]',
        '  a, iterate: The export drops the last row.',
        '  b, remove: no reason recorded',
        '  Suggestion: Read what the person noticed after release. A criterion checked by the person, or a line in the spec guide, could catch it before the merge.',
        'Nothing was changed: act on a lesson only if it helps.',
      ].join('\n'),
    )
  })

  it('says what it looked for when nothing recurs, on exact text', () => {
    expect(formatLessons([], { builds: 6, decisions: 1 }, 'across every repository')).toBe(
      [
        'No pattern recurs in at least 2 of the 6 builds across every repository yet.',
        'Looked for, in 6 builds and 1 decision after release: checks failing first, criteria failing first, builds fixing their own check, criteria wl could not verify, builds out of attempts or followed up, a failing base, changes sent back after release.',
      ].join('\n'),
    )
  })
})

describe('wl lessons', () => {
  /** Records a build whose first attempt failed lint, as wl would have. */
  const record = (store: string, repo: string, slug: string) => {
    const id = newRunId(slug)
    appendEvent(store, id, repo, {
      type: 'plan.started',
      slug,
      idea: slug,
      workType: 'feat',
      issue: null,
    })
    appendEvent(store, id, repo, {
      type: 'build.started',
      branch: `feat/${slug}`,
      base: 'b',
      limit: 3,
    })
    appendEvent(store, id, repo, {
      type: 'check.recorded',
      attempt: 1,
      passed: false,
      tree: 't',
      checks: [{ name: 'lint', passed: false }],
    })
  }

  it('reads this repository, or every one with --all', async () => {
    const store = tempDir()
    const here = tempRepo()
    const other = tempRepo()
    record(store, here, 'one-change')
    record(store, other, 'two-change')
    record(store, other, 'three-change')
    const io = () => memoryIo(here, { WHOLELOOP_HOME: store })
    const local = io()
    expect(await run(['lessons'], local)).toBe(0)
    expect(local.stdout.join('\n')).toContain(
      'No pattern recurs in at least 2 of the 1 builds in this repository yet.\nLooked for, in 1 builds and 0 decisions after release:',
    )
    const all = io()
    expect(await run(['lessons', '--all', '--json'], all)).toBe(0)
    const payload = JSON.parse(all.stdout.join(''))
    expect(payload).toMatchObject({
      schema: 'wholeloop/lessons@1',
      scope: 'all',
      builds: 3,
      decisions: 0,
      lookedFor: [
        'first-attempt',
        'first-attempt-criteria',
        'own-check',
        'unverified-tests',
        'out-of-attempts',
        'failing-base',
        'sent-back',
      ],
    })
    expect(
      payload.lessons.map((lesson: { pattern: string; runs: string[] }) => [
        lesson.pattern,
        lesson.runs.length,
      ]),
    ).toEqual([['first-attempt', 3]])
  })
})

describe('builds that fixed their own check (#116)', () => {
  it('lists each build note, from two builds with notes, on exact text', () => {
    const runs = [
      build('export-csv', { notes: ['Prices are stored in cents, so compare them as integers.'] }),
      build('import-contacts', { notes: ['Fixture dates are UTC, so compare them unconverted.'] }),
      build('trim-names'),
    ]
    expect(formatLessons(findLessons(runs), lessonCounts(runs), 'in this repository')).toBe(
      [
        'Lessons from 3 builds in this repository:',
        '- A build had to fix its own check, in 2 of 3 builds. (export-csv, import-contacts) [own-check]',
        '  export-csv: Prices are stored in cents, so compare them as integers.',
        '  import-contacts: Fixture dates are UTC, so compare them unconverted.',
        '  Suggestion: Add what these notes say about the repository to its guidance, so the next spec and build start from it.',
        'Nothing was changed: act on a lesson only if it helps.',
      ].join('\n'),
    )
  })

  it('is no lesson from one build with a note', () => {
    expect(findLessons([build('a', { notes: ['x'] }), build('b')])).toEqual([])
  })

  it("shows a build's note instead of its evidence line in the criteria lesson", () => {
    const failed = (slug: string, notes: string[]) =>
      build(slug, {
        notes,
        history: [
          {
            followUp: 0,
            attempt: 1,
            passed: false,
            failing: ['criterion 1'],
            failedEvidence: ['command "node check.mjs" exited 1: 3 rows differ.'],
          },
          { followUp: 0, attempt: 2, passed: true, failing: [] },
        ],
      })
    const [criteria] = findLessons([
      failed('a', ['Totals include tax, so the check adds it.']),
      failed('b', []),
    ])
    expect(criteria?.details).toEqual([
      'a: Totals include tax, so the check adds it.',
      'b: 3 rows differ.',
    ])
  })
})
