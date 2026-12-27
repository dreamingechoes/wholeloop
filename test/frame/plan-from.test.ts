// A plan started from a framed problem carries it, and every run shows where it came from (#244).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { problemDone } from '../../src/plan/initiative.js'
import type { RunState } from '../../src/state/run-state.js'
import { findRun, listRuns } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { nextAction } from '../../src/status/next.js'
import { statusRuns } from '../../src/status/runs.js'
import { initiativePath } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { prdFields } from '../helpers/prd.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const PROBLEM_SLUG = 'slow-report-exports'

const PROBLEM = `---
slug: ${PROBLEM_SLUG}
type: problem
---
# Report exports time out for large accounts

## Problem
Accounts with more than a year of data cannot export their monthly report.

## Owner
The reports team decides; account administrators feel it.

## Evidence
- Three of the last ten support requests are export timeouts. Source: the support inbox.

## Unknowns
How many accounts are affected without asking.

## Success measure
No export timeout in the support inbox in the month after release.
`

const INITIATIVE = `---
slug: faster-exports
type: initiative
status: draft
---
# Faster exports

${prdFields('Report exports time out.', 'Large accounts export their reports.').replace(
  'N/A — acceptance is checked directly.',
  '| Metric | Kind | Baseline | Target | Source | Window | Closing rule |\n| --- | --- | --- | --- | --- | --- | --- |\n| export-timeout | guardrail | unverified — no baseline | at most 0 | metric.export-timeout | one month | count completed export attempts |',
)}
## Goal
Large accounts export their reports without timeouts.

## Context
Exports run in one request.

## Slices
- [ ] stream-export-rows (feat): Exports stream their rows.
- [ ] export-progress (feat): The export page shows progress.

## Out of scope
- New formats.

## Open questions
`

function project() {
  const store = tempDir()
  const repo = tempRepo()
  const wl = async (...args: string[]) => {
    const out = memoryIo(repo, {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      WHOLELOOP_HOME: store,
    })
    const code = await run(args, out)
    return { code, out: out.stdout.join('\n'), err: out.stderr.join('\n') }
  }
  const write = (slug: string, file: string, text: string) =>
    writeFileSync(join(repo, '.wholeloop', 'work', slug, file), text)
  return { store, repo, wl, write }
}

async function decided(decision: 'go' | 'hold' | 'drop' | null = 'go') {
  const p = project()
  await p.wl('frame', 'start', PROBLEM_SLUG, 'Report exports time out')
  p.write(PROBLEM_SLUG, 'problem.md', PROBLEM)
  if (decision) await p.wl('frame', 'decide', PROBLEM_SLUG, decision, '--note', 'It costs renewals')
  return p
}

describe('wl plan start --from', () => {
  it('carries the problem, its evidence, unknowns and success measure, and records the link', async () => {
    const { wl, store, repo } = await decided()
    const result = await wl(
      'plan',
      'start',
      'stream-exports',
      '--from',
      PROBLEM_SLUG,
      'Stream exports',
    )
    expect(result.code).toBe(0)
    expect(result.out).toContain(`From: ${PROBLEM_SLUG} (decided go: It costs renewals)`)
    expect(result.out).toContain(
      'Problem: Accounts with more than a year of data cannot export their monthly report.',
    )
    expect(result.out).toContain(
      'Evidence:\n- Three of the last ten support requests are export timeouts. Source: the support inbox.',
    )
    expect(result.out).toContain('Unknowns: How many accounts are affected without asking.')
    expect(result.out).toContain(
      'Success measure: No export timeout in the support inbox in the month after release. Start the Success section from it, as the spec guide says.',
    )
    // The frame's measure replaces the generic reminder to propose one.
    expect(result.out).not.toContain('Success: a feature is a change users notice')
    const plan = findRun(store, repo, 'stream-exports')
    expect(plan?.from).toEqual({ run: findRun(store, repo, PROBLEM_SLUG)?.id, slug: PROBLEM_SLUG })
    expect(readRun(store, plan?.id ?? '')[0]).toMatchObject({
      type: 'plan.started',
      from: { slug: PROBLEM_SLUG },
    })
  })

  it('adds the problem to the wholeloop/plan-start@1 object', async () => {
    const { wl } = await decided()
    const result = await wl(
      'plan',
      'start',
      'stream-exports',
      '--from',
      PROBLEM_SLUG,
      'Stream',
      '--json',
    )
    expect(JSON.parse(result.out)).toMatchObject({
      schema: 'wholeloop/plan-start@1',
      proposeSuccess: true,
      from: {
        slug: PROBLEM_SLUG,
        note: 'It costs renewals',
        successMeasure: 'No export timeout in the support inbox in the month after release.',
        evidence: [
          'Three of the last ten support requests are export timeouts. Source: the support inbox.',
        ],
      },
    })
  })

  it('works for an initiative, whose slices carry its problem', async () => {
    const { wl, store, repo, write } = await decided()
    const started = await wl(
      'plan',
      'start',
      'faster-exports',
      '--type',
      'initiative',
      '--from',
      PROBLEM_SLUG,
      'Faster exports',
    )
    expect(started.code).toBe(0)
    expect(started.out).toContain("It starts the PRD's first measurement row.")
    const draft = readFileSync(initiativePath(repo, 'faster-exports'), 'utf8')
    expect(draft).toContain('## Problem\n')
    expect(draft).toContain('Expected result: No export timeout')
    expect(draft).toContain(
      '| success | adoption | unverified — no baseline was recorded in the frame | No export timeout',
    )
    write('faster-exports', 'initiative.md', INITIATIVE)
    expect((await wl('plan', 'approve', 'faster-exports')).code).toBe(0)
    const slice = await wl(
      'plan',
      'start',
      'stream-export-rows',
      '--in',
      'faster-exports',
      'Exports stream their rows',
    )
    expect(slice.code).toBe(0)
    expect(slice.out).toContain('PRD Problem: Report exports time out.')
    expect(findRun(store, repo, 'stream-export-rows')?.from?.slug).toBe(PROBLEM_SLUG)

    const status = (await wl('status')).out
    expect(status).toMatch(
      /slow-report-exports\s+go\s+It costs renewals; planned as faster-exports \(for /,
    )
    expect(status).toMatch(
      /faster-exports\s+approved\s+initiative, 0 of 2 slices merged; .*\(from slow-report-exports\)/,
    )
  })

  it.each([
    ['no slice', INITIATIVE, false],
    [
      'this slice',
      INITIATIVE.replace(
        'Exports stream their rows.',
        'Exports stream their rows.\n  Covers: instruments export-timeout',
      ),
      true,
    ],
    [
      'a sibling',
      INITIATIVE.replace(
        'The export page shows progress.',
        'The export page shows progress.\n  Covers: instruments export-timeout',
      ),
      false,
    ],
  ])('gives a slice only the PRD metric it instruments (%s)', async (_name, text, included) => {
    const { wl, write } = await decided()
    await wl('plan', 'start', 'faster-exports', '--type', 'initiative', '--from', PROBLEM_SLUG, 'x')
    write('faster-exports', 'initiative.md', text)
    const approved = await wl('plan', 'approve', 'faster-exports')
    expect(approved.code, approved.err).toBe(0)
    const slice = await wl(
      'plan',
      'start',
      'stream-export-rows',
      '--in',
      'faster-exports',
      'Stream',
    )
    expect(slice.code, slice.err).toBe(0)
    expect(slice.out.includes('Instruments export-timeout:')).toBe(included)
  })

  it.each([
    [null, `${PROBLEM_SLUG} is still being framed, with no decision yet.`],
    ['hold', `${PROBLEM_SLUG} is on hold: It costs renewals.`],
    ['drop', `${PROBLEM_SLUG} was dropped: It costs renewals.`],
  ] as const)('refuses a problem decided %s', async (decision, message) => {
    const { wl } = await decided(decision)
    const result = await wl('plan', 'start', 'stream-exports', '--from', PROBLEM_SLUG, 'Stream')
    expect(result.code).toBe(3)
    expect(result.err).toContain(message)
  })

  it('refuses a name that is not a framed problem', async () => {
    const { wl } = await decided()
    const result = await wl('plan', 'start', 'stream-exports', '--from', 'no-such', 'Stream')
    expect(result.code).toBe(3)
    expect(result.err).toContain('No framed problem or brief named no-such here.')
  })

  it.each([
    ['--in', 'faster-exports'],
    ['--after', 'x'],
    ['--lesson', 'own-check'],
  ])('refuses --from with %s', async (flag, value) => {
    const { wl } = await decided()
    const result = await wl('plan', 'start', 'x-y', '--from', PROBLEM_SLUG, flag, value, 'Idea')
    expect(result.code).toBe(2)
    expect(result.err).toContain('A plan starts from one origin')
  })
})

describe('the link in status and next', () => {
  it('shows the problem on the plan and the plan on the problem', async () => {
    const { wl } = await decided()
    await wl('plan', 'start', 'stream-exports', '--from', PROBLEM_SLUG, 'Stream exports')
    const status = (await wl('status')).out
    expect(status).toMatch(
      /stream-exports\s+planning\s+spec in progress \(from slow-report-exports\)/,
    )
    expect(status).toMatch(
      /slow-report-exports\s+go\s+It costs renewals; planned as stream-exports/,
    )
  })

  it('stops pointing to the plan of a problem once one starts from it', async () => {
    const { wl, store, repo } = await decided()
    const next = () => nextAction(listRuns(store, { repo }), () => false).action
    expect(next()).toMatchObject({ kind: 'plan', slug: PROBLEM_SLUG })
    expect(next().args).toBe(`--from ${PROBLEM_SLUG} <idea>`)
    await wl('plan', 'start', 'stream-exports', '--from', PROBLEM_SLUG, 'Stream exports')
    expect(next()).toMatchObject({ kind: 'plan', slug: 'stream-exports' })
  })

  it('names --from in the go decision and in the refusal of other commands', async () => {
    const { wl } = await decided(null)
    const go = await wl('frame', 'decide', PROBLEM_SLUG, 'go', '--note', 'Real')
    expect(go.out).toContain(`--from ${PROBLEM_SLUG} <idea>`)
    const build = await wl('build', 'start', PROBLEM_SLUG)
    expect(build.err).toContain(`wl plan start <slug> --from ${PROBLEM_SLUG} "<idea>"`)
  })
})

describe('a problem whose plans are finished (#259)', () => {
  const problem = { id: 'p', slug: 'slow-exports', kind: 'problem', phase: 'go' } as RunState
  const plan = (state: Partial<RunState>) =>
    ({
      id: `c-${Math.random()}`,
      kind: 'change',
      from: { run: 'p', slug: 'slow-exports' },
      partOf: null,
      merge: null,
      phase: 'in review',
      ...state,
    }) as RunState
  const merged = { merge: { commit: 'c0ffee', at: '2026-12-12' }, phase: 'learned' } as const
  it.each([
    ['every plan merged', [plan(merged)], true],
    ['one merged and one dropped', [plan(merged), plan({ phase: 'dropped' })], true],
    ['only dropped plans', [plan({ phase: 'dropped' })], false],
    ['a plan still in review', [plan(merged), plan({})], false],
    ['no plan', [], false],
  ])('is done with %s: %s', (_name, plans, done) => {
    expect(problemDone(problem, [problem, ...plans])).toBe(done)
    expect(statusRuns([problem, ...plans], () => true)[0]?.phase).toBe(done ? 'done' : 'go')
  })
})
