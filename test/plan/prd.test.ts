// PRD approval ties the plan's definitions to the slices that actually deliver them (#300).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { baselineProvenance, baselineValue, readPrdFields } from '../../src/plan/prd-fields.js'
import { approvalProblems, parseSpec } from '../../src/plan/spec.js'
import { initiativePath } from '../../src/workspace/paths.js'
import { SPEC } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const NAME = 'improve-checkout'
const MEASURES = `## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signup-rate | adoption | not instrumented | at least 3% | metric.signup-rate | one week | close Friday |
| error-count | guardrail | 2 (measured 2026-12-01 · count errors) | at most 5 | metric.error-count | one week | close Friday |`
const ROLLOUT = `## Rollout
Flag: flag.new-checkout

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 10% | Smoke passes | signup-rate at least 3% | error-count above 5 |
| 100% | First step closes | No new failures | Error count doubles |`
const LAUNCH = `## Launch
| Audience | Channel |
| --- | --- |
| customers | Release notes |`

const PRD = `# Improve checkout

## Problem
Checkout loses signups on slow devices.

## Hypothesis
A shorter form will improve signup rate.

## Who it is for
People signing up on slow devices.

## Goal
Signup works on slow devices.

## Acceptance
1. The form has only required fields.
2. The confirmation explains what happens next.

${MEASURES}

${ROLLOUT}

${LAUNCH}

## Risks
The first rollout step limits exposure.

## Out of scope
N/A — all affected steps are listed.

## Slices
- [ ] shorten-form (feat): Remove optional fields.
  Covers: acceptance 1; instruments signup-rate; adds flag new-checkout
- [ ] explain-confirmation (feat, after none): Improve the confirmation.
  Covers: acceptance 2
`

function fixture() {
  const repo = tempRepo()
  const env = { ...isolatedClientEnv(), WHOLELOOP_HOME: tempDir() }
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  return { repo, wl, file: initiativePath(repo, NAME) }
}

it('imports recognised sections, lists missing ones and leaves the source file alone', async () => {
  const { repo, wl, file } = fixture()
  const source =
    '# Checkout\r\n\r\n## Goal\r\nFewer timeouts.\r\n\r\n## Problem\r\nCheckout times out.\r\n'
  writeFileSync(join(repo, 'existing.md'), source)
  const imported = await wl(
    'plan',
    'start',
    NAME,
    '--type',
    'initiative',
    '--prd',
    'existing.md',
    '--json',
  )
  expect(imported.code, imported.err).toBe(0)
  expect(JSON.parse(imported.out).missing).toEqual([
    'Hypothesis',
    'Who it is for',
    'Acceptance',
    'Measurement plan',
    'Rollout',
    'Launch',
    'Risks',
    'Out of scope',
    'Slices',
  ])
  const draft = parseSpec(readFileSync(file, 'utf8'))
  expect(draft.title).toBe('Checkout')
  expect([...draft.sections.keys()].slice(0, 3)).toEqual(['Goal', 'Problem', 'Hypothesis'])
  expect(draft.sections.get('Problem')).toBe('Checkout times out.')
  expect(draft.sections.get('Goal')).toBe('Fewer timeouts.')
  expect(draft.sections.get('Rollout')).toContain('Flag: flag.<name>')
  expect(readFileSync(join(repo, 'existing.md'), 'utf8')).toBe(source)
  const text = await wl(
    'plan',
    'start',
    'other-checkout',
    '--type',
    'initiative',
    '--prd',
    'existing.md',
  )
  expect(text.out).toContain(
    'PRD sections to complete: Hypothesis, Who it is for, Acceptance, Measurement plan',
  )
})

it.each([
  [PRD.replace('## Problem\nCheckout loses signups on slow devices.\n\n', ''), 'Problem is empty.'],
  [PRD.replace('## Risks\nThe first rollout step limits exposure.', '## Risks'), 'Risks is empty.'],
  [PRD.replace('not instrumented', '3%'), 'Metric signup-rate needs a baseline provenance label.'],
  [
    PRD.replace('; instruments signup-rate', ''),
    'Metric signup-rate is not instrumented. Name the slice that instruments it.',
  ],
  [
    PRD.replace('acceptance 2', 'acceptance 7'),
    'explain-confirmation covers acceptance 7, which is not listed.',
  ],
] as const)('reports an incomplete PRD: %s', async (text, problem) => {
  const { wl, file } = fixture()
  expect((await wl('plan', 'start', NAME, '--type', 'initiative', 'Improve checkout')).code).toBe(0)
  writeFileSync(file, text)
  const result = await wl('plan', 'approve', NAME)
  expect(result.code).toBe(3)
  expect(result.err).toContain(problem)
})

it('gives each slice only its approved parts even after the working PRD is edited', async () => {
  const { wl, file } = fixture()
  expect((await wl('plan', 'start', NAME, '--type', 'initiative', 'Improve checkout')).code).toBe(0)
  writeFileSync(file, PRD)
  const approved = await wl('plan', 'approve', NAME, '--json')
  expect(approved.code, approved.err).toBe(0)
  expect(JSON.parse(approved.out).slices[0].covers).toEqual({
    acceptance: [1],
    metrics: ['signup-rate'],
    flag: 'new-checkout',
  })
  writeFileSync(file, PRD.replace('Checkout loses signups on slow devices.', 'Unapproved text.'))
  const first = await wl('plan', 'start', 'shorten-form', '--in', NAME, 'Shorten the form')
  expect(first.code, first.err).toBe(0)
  expect(first.out).toContain('PRD Problem: Checkout loses signups on slow devices.')
  expect(first.out).toContain('PRD Goal: Signup works on slow devices.')
  expect(first.out).toContain('Acceptance 1: The form has only required fields.')
  expect(first.out).toContain('Instruments signup-rate: adoption')
  expect(first.out).toContain('Adds flag: flag.new-checkout')
  expect(first.out).not.toContain('error-count')
  expect(first.out).not.toContain('The confirmation explains')

  const second = await wl(
    'plan',
    'start',
    'explain-confirmation',
    '--in',
    NAME,
    'Explain',
    '--json',
  )
  expect(second.code, second.err).toBe(0)
  expect(JSON.parse(second.out).prd).toEqual({
    problem: 'Checkout loses signups on slow devices.',
    goal: 'Signup works on slow devices.',
    acceptance: [{ number: 2, text: 'The confirmation explains what happens next.' }],
    metrics: [],
  })
})

it('checks the same optional sections in the spec of a single change', () => {
  const spec = parseSpec(`${SPEC}\n${MEASURES}\n\n${ROLLOUT}\n\n${LAUNCH}\n`)
  expect(approvalProblems(spec)).toEqual([])
  const fields = readPrdFields(spec.sections)
  expect(fields.metrics).toHaveLength(2)
  expect(fields.rollout).toMatchObject({
    flag: 'flag.new-checkout',
    steps: [{ exposure: 10 }, { exposure: 100 }],
  })
  expect(fields.launch).toEqual([{ audience: 'customers', channel: 'Release notes' }])
  expect(
    approvalProblems(parseSpec(`${SPEC}\n${MEASURES.replace('not instrumented', '3%')}`)),
  ).toContain('Metric signup-rate needs a baseline provenance label.')
})

it.each([
  ['0 (measured 2026-12-01 · command)', 'measured'],
  ['unverified — no data from the old version', 'unverified'],
  ['3% (inherited — the weekly report)', 'inherited'],
  ['none by construction', 'none by construction'],
  ['not instrumented', 'not instrumented'],
  ['0%', null],
] as const)('reads provenance from %s', (baseline, label) => {
  expect(baselineProvenance(baseline)).toBe(label)
})

it('accepts notes outside the tables and quotes an incomplete row', () => {
  const measurement =
    'Dashboard readings are reviewed weekly.\n\n| Metric | Kind | Baseline | Target | Source | Window | Closing rule |\n| --- | --- | --- | --- | --- | --- | --- |\n| signups | adoption | 2 (declared 2026-12-01 · dashboard) | at least 3 | person: dashboard | week | Friday |\n\nCheckpoints: D+7, D+30\n\nOnly complete days count.'
  const rollout =
    'Apply during business hours.\n\nFlag: flag.signup\n\n| Exposure | Entry | Exit | Rollback |\n| --- | --- | --- | --- |\n| 10% | always | always | none |\n\nWait for the usual review.'
  const fields = readPrdFields(
    new Map([
      ['Measurement plan', measurement],
      ['Rollout', rollout],
    ]),
  )
  expect(fields.problems).toEqual([])
  expect(fields.checkpoints).toEqual([7, 30])
  expect(fields.metrics[0]?.source).toBe('person: dashboard')
  expect(baselineProvenance(fields.metrics[0]?.baseline ?? '')).toBe('declared')
  expect(
    readPrdFields(new Map([['Rollout', rollout.replace('always | none', 'always |')]])).problems[0],
  ).toContain('| 10% | always | always | |')
})

it.each([
  ['69132 bytes (measured 2026-12-01 · report)', { value: 69132, unit: 'bytes' }],
  ['90% (declared 2026-12-01 · dashboard)', { value: 90, unit: '%' }],
  ['measured 2026-12-01 · dashboard, last 30 days: 90%', { value: 90, unit: '%' }],
  [
    'measured 2026-12-01 · metric.page-weight on https://example.com/post/ at 0%: 69132 bytes',
    { value: 69132, unit: 'bytes' },
  ],
  [
    'declared 2026-12-01 · report: 402 visitors, 647 page views = 1.61 page views per visitor',
    { value: 1.61, unit: 'page views per visitor' },
  ],
  ['measured 2026-12-01 · report: 402 visitors, 647 page views', null],
  ['measured 2026-12-01 · https://example.com:8080/post/', null],
  [
    '402 visitors, 647 page views = 1.61 page views per visitor (declared 2026-12-01 · report)',
    { value: 1.61, unit: 'page views per visitor' },
  ],
  ['402 visitors, 647 page views (declared 2026-12-01 · report)', null],
  ['unverified — no data from the old version', null],
] as const)('extracts the comparison quantity from %s', (cell, value) => {
  expect(baselineValue(cell)).toEqual(value)
})
