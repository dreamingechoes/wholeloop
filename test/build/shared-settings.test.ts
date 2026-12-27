// Slices started from one uncommitted settings change each commit it; each build and pull request
// says so, and the second merge takes the duplicate in cleanly (#259).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { sharedSettings } from '../../src/build/shared-settings.js'
import type { RunState } from '../../src/state/run-state.js'
import { run as sh, tempRepo } from '../helpers/temp.js'

const CONFIG = '{\n  "checks": [{ "name": "build", "command": "npm run build" }]\n}\n'

/** A branch off main whose first commit adds the settings, as wl build start makes it. */
function branchWithSettings(repo: string, branch: string, config = CONFIG) {
  sh(repo, 'git', ['switch', '-q', '-c', branch, 'main'])
  writeFileSync(join(repo, '.wholeloop', 'config.json'), config)
  sh(repo, 'git', ['add', '.wholeloop/config.json'])
  sh(repo, 'git', ['commit', '-qm', 'chore(wholeloop): declare the checks for this project'])
  const settings = sh(repo, 'git', ['rev-parse', 'HEAD'])
  writeFileSync(join(repo, `${branch.replace('/', '-')}.txt`), branch)
  sh(repo, 'git', ['add', '-A'])
  sh(repo, 'git', ['commit', '-qm', `feat: ${branch}`])
  sh(repo, 'git', ['switch', '-q', 'main'])
  return settings
}

const build = (slug: string, branch: string, setup: string, state: Partial<RunState> = {}) =>
  ({
    id: `run-${slug}`,
    slug,
    branch,
    merge: null,
    phase: 'in review',
    setupCommits: [setup],
    ...state,
  }) as RunState

it('names the other builds whose settings commit holds the same configuration', () => {
  const repo = tempRepo({ 'README.md': '# fixture\n', '.wholeloop/.keep': '' })
  const first = branchWithSettings(repo, 'feat/first-slice')
  const second = branchWithSettings(repo, 'feat/second-slice')
  const other = branchWithSettings(repo, 'feat/other-change', '{ "checks": [] }\n')
  const a = build('first-slice', 'feat/first-slice', first)
  const b = build('second-slice', 'feat/second-slice', second)
  const c = build('other-change', 'feat/other-change', other)
  expect(sharedSettings(repo, b, second, [a, b, c])).toEqual([
    { slug: 'first-slice', branch: 'feat/first-slice' },
  ])
  expect(sharedSettings(repo, b, second, [{ ...a, merge: { commit: 'x', at: 'y' } }, b])).toEqual(
    [],
  )
  expect(sharedSettings(repo, b, second, [{ ...a, phase: 'dropped' }, b])).toEqual([])
})

it('merges the second branch cleanly once the first is in', () => {
  const repo = tempRepo({ 'README.md': '# fixture\n', '.wholeloop/.keep': '' })
  branchWithSettings(repo, 'feat/first-slice')
  branchWithSettings(repo, 'feat/second-slice')
  sh(repo, 'git', ['merge', '-q', '--no-ff', '-m', 'first', 'feat/first-slice'])
  sh(repo, 'git', ['merge', '-q', '--no-ff', '-m', 'second', 'feat/second-slice'])
  expect(sh(repo, 'git', ['show', 'HEAD:.wholeloop/config.json'])).toBe(CONFIG.trim())
  expect(sh(repo, 'git', ['diff', '--name-only', 'HEAD^1', 'HEAD'])).toBe('feat-second-slice.txt')
})
