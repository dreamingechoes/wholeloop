// A build runs in its own worktree, so the person's checkout keeps its branch and its uncommitted
// changes from the start of the build to its pull request (#157).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/plan/workspace.js'
import { repositoryLines } from '../../src/release/repository.js'
import { findRun } from '../../src/state/runs.js'
import { fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const WORKTREE = `.wholeloop/worktrees/${SLUG}`
const COLLAPSE = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
const FIXED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"

/** A repository with an approved spec, an origin, and the person's own work in progress. */
async function approved() {
  const repo = tempRepo({
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    'notes.md': 'notes\n',
  })
  const remote = join(tempDir('wl-remote-'), 'origin.git')
  mkdirSync(remote)
  sh(remote, 'git', ['init', '--quiet', '--bare'])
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
  return { repo, store, gh, io, worktree, state, untouched }
}

/** The build's change, made where the build runs. */
function implement(dir: string) {
  writeFileSync(join(dir, 'titles.test.js'), titleTests(COLLAPSE))
  writeFileSync(join(dir, 'titles.js'), FIXED)
}

describe('a build in its own worktree', () => {
  it('goes from start to pull request without touching the person’s checkout', async () => {
    const { repo, io, worktree, state, untouched } = await approved()
    const start = io()
    expect(await run(['build', 'start', SLUG], start)).toBe(0)
    expect(start.stdout.join('\n')).toContain(
      [
        `Started ${SLUG} on fix/${SLUG}.`,
        `Building in ${WORKTREE}/: edit files there; your checkout is not touched.`,
      ].join('\n'),
    )
    expect(state()).toMatchObject({ phase: 'building', worktree: WORKTREE })
    expect(sh(worktree, 'git', ['branch', '--show-current'])).toBe(`fix/${SLUG}`)
    untouched()

    implement(worktree)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(await run(['build', 'finish', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    expect(sh(worktree, 'git', ['show', '--name-only', '--format=', 'HEAD']).split('\n')).toEqual([
      'titles.js',
      'titles.test.js',
    ])
    expect(await run(['pr', SLUG], io())).toBe(0)
    expect(state()?.phase).toBe('in review')
    untouched()
    // The person's checkout never saw the build's files.
    expect(readFileSync(join(repo, 'titles.js'), 'utf8')).not.toBe(FIXED)
  })

  it('works from inside the worktree as from the person’s checkout', async () => {
    const { io, worktree } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    implement(worktree)
    const status = io({}, worktree)
    expect(await run(['status'], status)).toBe(0)
    expect(status.stdout.join('\n')).toContain(`implementing in ${WORKTREE}, no checks run yet`)
    const next = io({}, worktree)
    expect(await run(['next'], next)).toBe(0)
    expect(next.stdout.join('\n')).toContain(`${SLUG} is being built.`)
    // Criteria name their scripts relative to the work folder, which the worktree links to.
    expect(existsSync(join(worktree, '.wholeloop', 'work', SLUG, 'spec.md'))).toBe(true)
    expect(await run(['check', '--for', SLUG], io({}, worktree))).toBe(0)
    expect(sh(worktree, 'git', ['status', '--porcelain'])).toBe(
      'M titles.js\n M titles.test.js'.trimStart(),
    )
  })

  it('takes a follow-up in a worktree made again after it was removed', async () => {
    const { repo, io, worktree, state, untouched } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    implement(worktree)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    expect(await run(['pr', SLUG], io())).toBe(0)
    const first = state()?.commit
    sh(repo, 'git', ['worktree', 'remove', WORKTREE])

    const reopen = io()
    expect(await run(['build', 'start', SLUG], reopen)).toBe(0)
    expect(reopen.stdout.join('\n')).toContain(
      `Reopened ${SLUG} on fix/${SLUG} for a follow-up to ${first?.slice(0, 7)}.`,
    )
    expect(sh(worktree, 'git', ['rev-parse', 'HEAD'])).toBe(first)
    writeFileSync(
      join(worktree, 'titles.test.js'),
      titleTests(COLLAPSE, "test('collapses runs', () => assert.equal(title('a    b'), 'a b'))"),
    )
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'test(titles): cover runs'], io()),
    ).toBe(0)
    expect(sh(worktree, 'git', ['rev-parse', 'HEAD^'])).toBe(first)
    untouched()
  })

  it('leaves nothing behind when a new build is refused', async () => {
    const { repo, io, worktree } = await approved()
    sh(repo, 'git', ['switch', '--quiet', 'main'])
    writeFileSync(
      join(repo, 'titles.test.js'),
      `${titleTests()}test('fails', () => { throw new Error('base') })\n`,
    )
    sh(repo, 'git', ['commit', '--quiet', '-am', 'break the base'])
    sh(repo, 'git', ['push', '--quiet'])
    sh(repo, 'git', ['switch', '--quiet', 'person/draft'])
    const start = io()
    expect(await run(['build', 'start', SLUG], start)).toBe(3)
    expect(start.stderr.join('')).toContain('The base already fails its checks')
    expect(existsSync(worktree)).toBe(false)
    expect(sh(repo, 'git', ['branch', '--list', `fix/${SLUG}`])).toBe('')
  })
})

describe('the release of a build in a worktree', () => {
  it('names the worktree to remove before the branch', () => {
    expect(
      repositoryLines(
        {
          current: 'main',
          branch: `fix/${SLUG}`,
          base: 'main',
          behind: 0,
          remoteBranch: false,
          localBeyond: [],
          worktree: WORKTREE,
        },
        'abcdef1234567890',
      ),
    ).toEqual([
      "The build's worktree is still here. Remove it before the branch:",
      `  git worktree remove ${WORKTREE}`,
      'The merged branch is still here. It holds nothing beyond the merge, so it is safe to remove:',
      `  git branch -D fix/${SLUG}`,
    ])
  })
})
