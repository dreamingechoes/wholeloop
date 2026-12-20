// A build runs in its own worktree, so the person's checkout keeps its branch and its uncommitted
// changes from the start of the build to its pull request (#157).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/plan/workspace.js'
import { findRun } from '../../src/state/runs.js'
import { fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture, run as sh, tempDir, tempRepo } from '../helpers/temp.js'

export const WORKTREE = `.wholeloop/worktrees/${SLUG}`
export const COLLAPSE = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
export const FIXED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"

/** A repository with an approved spec, an origin, and the person's own work in progress. */
export async function prepareApproved(extra: Record<string, string> = {}) {
  const repo = tempRepo({
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node titles.test.js' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    'notes.md': 'notes\n',
    ...extra,
  })
  const remote = join(tempDir('wl-remote-'), 'origin.git')
  mkdirSync(remote)
  sh(remote, 'git', ['init', '--quiet', '--template=', '--bare', '--initial-branch=main'])
  sh(repo, 'git', ['remote', 'add', 'origin', remote])
  sh(repo, 'git', ['push', '--quiet', '-u', 'origin', 'main'])
  const store = tempDir()
  const gh = fakeGh()
  const env = {
    ...process.env,
    WHOLELOOP_HOME: store,
    PATH: `${gh.bin}${delimiter}${process.env.PATH}`,
  }
  const io = (extra: NodeJS.ProcessEnv = {}, cwd = repo) => memoryIo(cwd, { ...env, ...extra })
  expect(
    await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces in titles'], io()),
  ).toBe(0)
  writeFileSync(specPath(repo, SLUG), SPEC)
  expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
  // The person keeps working: a change to a tracked file and a new file, on a branch of their own.
  sh(repo, 'git', ['switch', '--quiet', '-c', 'person/draft'])
  writeFileSync(join(repo, 'notes.md'), 'notes, being edited\n')
  writeFileSync(join(repo, 'scratch.txt'), 'mine\n')
  const worktree = join(repo, WORKTREE)
  const state = () => findRun(store, repo, SLUG)
  const untouched = () => {
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe('person/draft')
    expect(readFileSync(join(repo, 'notes.md'), 'utf8')).toBe('notes, being edited\n')
    expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('M notes.md\n?? scratch.txt')
  }
  return { repo, remote, store, gh, io, worktree, state, untouched }
}

export const approved = repeatFixture(prepareApproved, ({ repo, remote, store, gh }) => [
  repo,
  remote,
  store,
  gh.bin,
])

export const approvedWithDirectCheck = repeatFixture(
  () =>
    prepareApproved({
      '.wholeloop/config.json': JSON.stringify({
        checks: [{ name: 'test', command: 'node titles.test.js' }],
      }),
    }),
  ({ repo, remote, store, gh }) => [repo, remote, store, gh.bin],
)

/** The build's change, made where the build runs. */
export function implement(dir: string) {
  writeFileSync(join(dir, 'titles.test.js'), titleTests(COLLAPSE))
  writeFileSync(join(dir, 'titles.js'), FIXED)
}
