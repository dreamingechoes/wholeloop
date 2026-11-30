// Recurring patterns across recorded runs become lessons with their evidence (#91).
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findLessons, formatLessons } from '../../src/learn/lessons.js'
import type { RunState } from '../../src/state/project.js'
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
    ...extra,
  }) as RunState

const failedFirst = (slug: string, failing: string[]) =>
  build(slug, {
    history: [
      { followUp: 0, attempt: 1, passed: false, failing },
      { followUp: 0, attempt: 2, passed: true, failing: [] },
    ],
  })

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
  ])('%s', (_name, runs, patterns) => {
    expect(findLessons(runs).map((lesson) => lesson.pattern)).toEqual(patterns)
  })

  it('names the evidence and a suggestion, on exact text', () => {
    const lessons = findLessons([
      failedFirst('a', ['lint']),
      failedFirst('b', ['lint']),
      build('c'),
    ])
    expect(formatLessons(lessons, 3, 'in this repository')).toBe(
      [
        'Lessons from 3 builds in this repository:',
        '- The check lint failed on the first attempt in 2 of 3 builds. (a, b)',
        '  Suggestion: Run lint while implementing, before wl check --for, so no attempt is spent on it. If it is slow, a quicker check for the same rule would help.',
        'Nothing was changed: act on a lesson only if it helps.',
      ].join('\n'),
    )
    expect(formatLessons([], 1, 'in this repository')).toBe(
      'No pattern recurs in at least 2 of the 1 builds in this repository yet.',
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
    expect(local.stdout.join('\n')).toBe(
      'No pattern recurs in at least 2 of the 1 builds in this repository yet.',
    )
    const all = io()
    expect(await run(['lessons', '--all', '--json'], all)).toBe(0)
    const payload = JSON.parse(all.stdout.join(''))
    expect(payload).toMatchObject({ schema: 'wholeloop/lessons@1', scope: 'all', builds: 3 })
    expect(
      payload.lessons.map((lesson: { pattern: string; runs: string[] }) => [
        lesson.pattern,
        lesson.runs.length,
      ]),
    ).toEqual([['first-attempt', 3]])
  })
})
