import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'
import type { Approvals } from '../../src/check/settings/work.js'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { repeatFixture, tempDir, tempRepo, WITHOUT_TRIAL } from '../helpers/temp.js'

export const SLUG = 'collapse-spaces-in-titles'
export const spec = `---
slug: ${SLUG}
status: draft
---
# Collapse spaces in titles

## Goal
Titles never contain repeated spaces.

## Context
Titles are trimmed but inner spaces are kept.

## Acceptance criteria
- [ ] 'a  b' becomes 'a b' — checked by test "collapses spaces"

## Out of scope
- Tabs.

## Checks
npm test

## Open questions
`
export const failing = 'module.exports = (value) => value.trim()\n'
export const fixed = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"
// The base passes its checks; the build adds the spec's test, which fails until the fix lands.
export const tests = (...cases: string[]) =>
  [
    "const { test } = require('node:test')",
    "const assert = require('node:assert/strict')",
    "const title = require('./titles.js')",
    "test('trims titles', () => assert.equal(title(' a '), 'a'))",
    ...cases,
    '',
  ].join('\n')
export const collapseTest = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
export const addSpecTest = (repo: string) =>
  writeFileSync(join(repo, 'titles.test.js'), tests(collapseTest))

export async function prepareApprovedBuild(
  options: { approve?: boolean; approvals?: Approvals; detectChecks?: boolean; trial?: true } = {},
) {
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      worktrees: 'off',
      ...(options.trial ? {} : WITHOUT_TRIAL),
      approvals: options.approvals,
      checks: options.detectChecks ? undefined : [{ name: 'test', command: 'node titles.test.js' }],
    }),
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node titles.test.js' } }),
    'titles.js': failing,
    'titles.test.js': tests(),
    '.gitignore': 'ignored.log\n',
  })
  const store = tempDir()
  const io = () => memoryIo(repo, { ...isolatedClientEnv(), WHOLELOOP_HOME: store })
  await run(['plan', 'start', SLUG, 'Collapse spaces in titles'], io())
  writeFileSync(specPath(repo, SLUG), spec)
  if (options.approve !== false) expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
  const state = () => findRun(store, repo, SLUG)
  return { repo, store, io, state }
}

export const approvedBuild = repeatFixture(prepareApprovedBuild, ({ repo, store }) => [repo, store])
export const detectedBuild = repeatFixture(
  () => prepareApprovedBuild({ detectChecks: true }),
  ({ repo, store }) => [repo, store],
)
