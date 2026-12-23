// Builds by level and model count only what headless turns recorded, and say when that is little.
import { describe, expect, it } from 'vitest'
import {
  difficultyLines,
  difficultyRows,
  levelProposals,
  proposalLines,
  type Recorded,
  sessionBuilds,
} from '../../src/cost/difficulty.js'
import type { RunEvent } from '../../src/state/events.js'
import { projectRun } from '../../src/state/project.js'

type Attempt = boolean
const small = { client: 'opencode', model: 'small' }
const medium = { client: 'opencode', model: 'medium' }

/** A run with one turn for each entry: the model that built and what its attempts gave. */
function recorded(
  level: 'easy' | 'hard' | null,
  turns: [{ client: string; model: string }, Attempt[], number | null][],
): Recorded {
  const base = { schema: 'wholeloop/event@2', at: '2026-12-01T10:00:00.000Z', repo: '/fixture' }
  let attempt = 0
  const events = [
    { type: 'plan.started', slug: 'trim-titles', workType: 'fix' },
    { type: 'plan.approved', hash: 'h', ...(level ? { difficulty: { level } } : {}) },
    { type: 'build.started', branch: 'fix/trim-titles', base: 'b', limit: 5, checks: [] },
    { type: 'headless.started', client: 'opencode', model: null },
    ...turns.flatMap(([choice, attempts, tokens], index) => [
      ...(index
        ? [
            {
              type: 'headless.moved-up',
              from: 'easy',
              to: 'normal',
              before: turns[index - 1]?.[0],
              after: choice,
              attempts: 2,
            },
          ]
        : []),
      { type: 'headless.turn-started', step: 'build', reserved: { tokens: 1, seconds: 1 } },
      ...attempts.map((passed) => {
        attempt += 1
        return { type: 'check.recorded', attempt, passed, tree: 't', checks: [] }
      }),
      {
        type: 'headless.turn',
        turn: { step: 'build', at: base.at, seconds: 10, tokens, recorded: [], ...choice },
      },
    ]),
  ].map((event) => ({ ...base, run: 'fixture', ...event })) as unknown as RunEvent[]
  const run = projectRun(events)
  if (!run) throw new Error('No run.')
  return { run, events }
}
const moved = () =>
  recorded('easy', [
    [small, [false, false], 100],
    [medium, [true], 50],
  ])
const passed = () => recorded('easy', [[small, [true], 100]])

describe('difficultyRows', () => {
  it('counts each model that worked on a build, and only its own first attempt', () => {
    expect(
      difficultyRows([moved(), passed(), recorded(null, [[medium, [false, true], 20]])]),
    ).toEqual([
      { level: 'easy', ...small, builds: 2, passedFirst: 1, movedUp: 1, tokens: 200, seconds: 20 },
      { level: 'easy', ...medium, builds: 1, passedFirst: 1, movedUp: 0, tokens: 50, seconds: 10 },
      {
        level: 'normal',
        ...medium,
        builds: 1,
        passedFirst: 0,
        movedUp: 0,
        tokens: 20,
        seconds: 10,
      },
    ])
  })

  it('leaves out a build that stopped before its first attempt', () => {
    expect(difficultyRows([recorded('easy', [[small, [], 100]]), passed()])).toMatchObject([
      { builds: 1, passedFirst: 1, tokens: 100 },
    ])
  })

  it('keeps unknown tokens unknown, and leaves builds of a session out', () => {
    const session = recorded('hard', [])
    const rows = difficultyRows([recorded('easy', [[small, [true], null]]), passed(), session])
    expect(rows).toMatchObject([{ builds: 2, tokens: null }])
    expect(sessionBuilds([passed(), session])).toBe(1)
    const lines = difficultyLines(rows, 1, String)
    expect(lines).toContain(
      'Too little evidence, with fewer than 5 builds: easy with opencode small.',
    )
    expect(lines.at(-1)).toBe(
      '1 build made in a session is not counted, because no model is recorded for it.',
    )
    expect(difficultyLines([], 0, String)).toEqual(['No headless build is recorded here yet.'])
  })
})

describe('levelProposals', () => {
  const steps = { build: medium, levels: { easy: small, hard: medium } }
  const rows = (ups: number, others: number) =>
    difficultyRows([
      ...Array.from({ length: ups }, moved),
      ...Array.from({ length: others }, passed),
    ])

  it.each<[string, number, number, RegExp | null]>([
    ['four of five moved up', 4, 1, /4 of 5 easy builds moved up.*\n.*build-easy-model <model>/],
    ['two of five moved up', 2, 3, null],
    ['none moved up', 0, 6, null],
    ['two of two moved up', 2, 0, /2 of 2 easy builds moved up.*too few to propose a change/],
  ])('when %s', (_name, ups, others, expected) => {
    const lines = proposalLines(levelProposals(rows(ups, others), steps)).join('\n')
    if (expected) expect(lines).toMatch(expected)
    else expect(lines).toBe('')
  })

  it('judges only the model that the settings choose now', () => {
    const changed = { ...steps, levels: { ...steps.levels, easy: medium } }
    expect(levelProposals(rows(5, 0), changed)).toEqual([])
  })
})
