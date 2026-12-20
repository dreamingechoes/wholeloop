// The PR approves launch copy. A decision prepares a flag change, and read-back records it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { writeRunFile } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'

import { call, decide, fixture, plan } from './fixture.js'

it('names an ambiguous baseline in a previously approved plan', async () => {
  const f = await fixture('command')
  writeFileSync(f.errorFile, 'no data\n')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  const id = findRun(f.store, f.repo, SLUG)?.id ?? ''
  // The earlier grammar accepted a labelled cell without extracting its comparison value.
  writeRunFile(
    f.store,
    id,
    'spec.md',
    plan.replace(
      'unverified — no baseline | at most 5%',
      'measured 2026-12-01 · dashboard: 1 request, 2 errors | at most baseline +5%',
    ),
  )
  writeFileSync(f.errorFile, '1%\n')
  const shown = await f.invoke(call)
  expect(shown.code, shown.err).toBe(0)
  expect(shown.out).toContain(
    'Metric errors: name one baseline number with its unit, using = before the comparison value in a compound cell.',
  )
})

it('compares with the baseline of a plan revised after its metric was first read', async () => {
  const relative = plan.replace(
    'Errors are low — checked by metric "errors" at most 5% | none',
    'metric "errors" at most +5% over baseline | checked by metric "errors" over baseline +5%, or the person sees a broken layout',
  )
  const f = await fixture('command', relative)
  writeFileSync(f.errorFile, 'no data\n')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  // The first read pins the metric's definition while the plan still has no baseline.
  expect((await f.invoke(call)).code).toBe(0)
  const id = findRun(f.store, f.repo, SLUG)?.id ?? ''
  writeRunFile(
    f.store,
    id,
    'spec.md',
    relative.replace(
      'unverified — no baseline',
      'measured 2026-12-01 · dashboard, last 30 days: 4%',
    ),
  )
  writeFileSync(f.errorFile, '4.1%\n')
  writeFileSync(f.exposureFile, '25%\n')
  expect((await f.invoke(decide('adopt', 'The existing step is 25%.'))).code).toBe(0)
  const shown = await f.invoke(call)
  expect(shown.code, shown.err).toBe(0)
  expect(shown.out).toContain('+2.5% over 4%, limit +5%')
  expect(shown.out).toContain('measured 2026-12-01 · dashboard')
  expect(shown.out).toContain('rollback: checked by metric "errors" over baseline +5% · not met')
})
