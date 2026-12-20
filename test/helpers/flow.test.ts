// A reusable checked fixture keeps the real proof and never shares mutable state between cases.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { committedBuild, SLUG } from './flow.js'
import { run as git } from './temp.js'

it('copies a checked build into independently owned checkouts, origins and records', async () => {
  const first = await committedBuild()
  const second = await committedBuild()
  expect(first.repo).not.toBe(second.repo)
  expect(first.remote).not.toBe(second.remote)
  expect(first.store).not.toBe(second.store)
  const state = findRun(second.store, second.repo, SLUG)
  expect(state?.phase).toBe('committed')
  expect(state?.lastCheck?.passed).toBe(true)
  expect(state?.lastCheck?.tree).toBe(git(second.repo, 'git', ['rev-parse', 'HEAD^{tree}']))
  expect(readRun(second.store, state?.id ?? '').every(({ repo }) => repo === second.repo)).toBe(
    true,
  )
  expect(git(second.repo, 'git', ['remote', 'get-url', 'origin'])).toBe(second.remote)
  const original = readFileSync(join(second.repo, 'titles.js'), 'utf8')
  writeFileSync(join(first.repo, 'titles.js'), 'changed only in the first fixture\n')
  expect(readFileSync(join(second.repo, 'titles.js'), 'utf8')).toBe(original)
  expect(await run(['pr', SLUG], second.io())).toBe(0)
  expect(findRun(first.store, first.repo, SLUG)?.phase).toBe('committed')
})
