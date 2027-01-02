// The scripted person approves the standalone spec before the policy drives it to a draft.
import { writeFileSync } from 'node:fs'
import type { JsonOutput } from '../../src/contracts/output.js'
import { SLUG } from './fixture.js'
import { SmokeStop } from './initiative.js'
import type { Fixture, Step } from './run.js'

const SPEC = `---
slug: ${SLUG}
type: fix
status: draft
---
# Collapse repeated spaces in task titles

## Goal
Collapse repeated spaces in task titles and keep trimming the ends.

## Context
The title helper trims the ends of the title but preserves repeated internal spaces.

## Acceptance criteria
- [ ] Repeated spaces collapse — checked by test "collapses repeated spaces"

## Out of scope
- Tabs.

## Checks
npm test

## Open questions
`

export async function standaloneRun(
  fixture: Fixture,
  client: string,
  model: string | undefined,
  steps: Step[],
) {
  fixture.wl('config', 'set', 'approvals', 'spec')
  fixture.saveSetup()
  const plan = JSON.parse(
    fixture.wl(
      'plan',
      'start',
      SLUG,
      '--type',
      'fix',
      'Collapse repeated spaces in task titles.',
      '--json',
    ),
  ) as JsonOutput<'wholeloop/plan-start@1'>
  if (!('spec' in plan)) throw new SmokeStop('Run: no standalone spec file was recorded.')
  writeFileSync(plan.spec, SPEC)
  fixture.wl('plan', 'check', SLUG)
  fixture.wl('plan', 'approve', SLUG)
  fixture.wl(
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'draft',
    '--preset',
    'overnight',
    '--paths',
    'titles.js,titles.test.js',
  )
  const base = fixture.head()
  const args = ['run', SLUG, '--client', client, ...(model ? ['--model', model] : []), '--json']
  const shell = await fixture.command(args)
  const report = JSON.parse(shell.output) as JsonOutput<'wholeloop/run@1'>
  if (!report.turns || !report.stop) throw new SmokeStop('Run: no controller report was returned.')
  steps.push({
    name: 'Approve the fixture spec and drive the run',
    phase: report.endpoint,
    actions: [
      'The scripted person approved the checked standalone spec.',
      ...report.turns.map(
        (turn) =>
          `${turn.step}: ${turn.recorded.join(', ') || 'no recorded step'} (${turn.seconds}s, ${turn.tokens ?? 'unknown'} output tokens).`,
      ),
      ...report.decisions.map((record) => `${record.point}: ${record.evidence}`),
      `${report.stop.message}\nNext: ${report.stop.next}`,
    ],
  })
  if (shell.code !== 0 || report.endpoint !== 'draft')
    throw new SmokeStop(`Run: ${report.stop.message}`)
  if (fixture.head() !== base || !fixture.pullRequest().isDraft)
    throw new SmokeStop('Run: the fixture did not stay at a draft pull request.')
}
