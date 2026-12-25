// Dropping keeps the run for status, lessons and cost. The cleanup is a set of commands for the
// person, so a dirty worktree or an unmerged commit can still be kept (#177).
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { runSteps } from '../../src/cost/steps.js'
import { findLessons } from '../../src/learn/lessons.js'
import { branchExists, remoteHasBranch } from '../../src/shared/git.js'
import type { NewEvent } from '../../src/state/events.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { fakeGh } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'trim-names'
const REASON = 'The import already trims names.'
const BRANCH = `fix/${SLUG}`
const WORKTREE = `.wholeloop/worktrees/${SLUG}`
const PR = { url: 'https://example.invalid/pull/7', number: 7 }
const build: NewEvent = { type: 'build.started', branch: BRANCH, base: 'main', limit: 3 }
const commit: NewEvent = { type: 'build.committed', commit: 'abc' }
const opened: NewEvent = { type: 'pr.opened', ...PR }
const merged: NewEvent = {
  type: 'pr.merged',
  ...PR,
  commit: 'abc',
  mergedAt: '2026-12-01T10:00:00Z',
}
const addRun = (repo: string, store: string, slug: string, events: NewEvent[]) => {
  appendEvent(store, slug, repo, { type: 'plan.started', slug })
  for (const event of events) appendEvent(store, slug, repo, event)
}

function fixture(events: NewEvent[] = []) {
  const repo = tempRepo()
  const store = tempDir()
  const gh = fakeGh()
  addRun(repo, store, SLUG, events)
  const isolated = isolatedClientEnv()
  const io = (env: NodeJS.ProcessEnv = {}) =>
    memoryIo(repo, {
      ...isolated,
      WHOLELOOP_HOME: store,
      PATH: `${gh.bin}${delimiter}${isolated.PATH}`,
      ...env,
    })
  return { repo, store, io, state: () => findRun(store, repo, SLUG) }
}

describe('wl drop', () => {
  it.each([
    ['planned', [], [REASON], 0],
    ['building', [build], [REASON], 0],
    ['committed', [build, commit], [REASON], 0],
    ['released', [build, commit, opened, merged], [REASON], 3],
    ['missing reason', [], [], 2],
    ['blank reason', [], ['  '], 2],
  ] as const)(
    'drops only unmerged work with a reason: %s',
    async (_label, events, reason, exit) => {
      const { io, store, state } = fixture([...events])
      const out = io()
      expect(await run(['drop', SLUG, ...reason], out)).toBe(exit)
      if (exit === 0) {
        expect(out.stdout).toEqual([`Dropped ${SLUG}. Reason: ${REASON}`])
        expect(state()).toMatchObject({ phase: 'dropped', dropReason: REASON })
        expect(readRun(store, SLUG).at(-1)).toMatchObject({ type: 'run.dropped', reason: REASON })
      } else {
        expect(readRun(store, SLUG)).toHaveLength(events.length + 1)
        expect(out.stderr.join('\n')).toContain(
          exit === 3 ? 'has already merged.' : 'give a quoted reason.',
        )
      }
    },
  )

  it('refuses a merge on the host that release has not recorded yet', async () => {
    const { io, state } = fixture([build, commit, opened])
    const out = io({ FAKE_GH_VIEW: JSON.stringify({ state: 'MERGED', mergedAt: merged.mergedAt }) })
    expect(await run(['drop', SLUG, REASON], out)).toBe(3)
    expect(state()?.phase).toBe('in review')
  })

  it('prints only what remains, leaving the worktree and both branches in place', async () => {
    const { io, repo, store } = fixture([{ ...build, worktree: WORKTREE }, commit, opened])
    const remote = tempDir('wl-drop-origin-')
    sh(remote, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
    sh(repo, 'git', ['remote', 'add', 'origin', remote])
    sh(repo, 'git', ['worktree', 'add', '--quiet', '-b', BRANCH, WORKTREE])
    sh(repo, 'git', ['push', '--quiet', 'origin', BRANCH])

    const draft = { FAKE_GH_VIEW: JSON.stringify({ state: 'OPEN', isDraft: true }) }
    const out = io(draft)
    expect(await run(['drop', SLUG, REASON], out)).toBe(0)
    expect(out.stdout.join('\n')).toBe(
      [
        `Dropped ${SLUG}. Reason: ${REASON}`,
        'To clean up from the repository root:',
        `  wl clean ${SLUG}`,
        `  gh pr close ${PR.url}`,
        `  git push origin --delete ${BRANCH}`,
      ].join('\n'),
    )
    expect(existsSync(join(repo, WORKTREE))).toBe(true)
    expect(branchExists(repo, BRANCH)).toBe(true)
    expect(remoteHasBranch(repo, BRANCH)).toBe(true)

    const cleanup = out.stdout
      .join('\n')
      .split('\n')
      .filter((line) => line.startsWith('  '))
    expect(await run(cleanup[0]?.trim().split(' ').slice(1) ?? [], io())).toBe(0)
    const ready = io({ FAKE_GH_VIEW: JSON.stringify({ state: 'OPEN', isDraft: false }) })
    expect(await run(['drop', SLUG, 'A reason is already recorded.', '--json'], ready)).toBe(0)
    expect(JSON.parse(ready.stdout.join(''))).toEqual({
      schema: 'wholeloop/drop@1',
      host: 'github',
      run: SLUG,
      slug: SLUG,
      reason: REASON,
      cleanup: { uncommitted: [], deleteRemoteBranch: `git push origin --delete ${BRANCH}` },
    })
    expect(readRun(store, SLUG).filter((event) => event.type === 'run.dropped')).toHaveLength(1)
    for (const command of cleanup.slice(1)) {
      const [bin, ...args] = command.trim().split(' ')
      expect(bin).toBeDefined()
      if (bin) execFileSync(bin, args, { cwd: repo, env: out.env })
    }
    expect(remoteHasBranch(repo, BRANCH)).toBe(false)
  })

  it.each([
    ['drop', false],
    ['drop', true],
    ['release', false],
    ['release', true],
    ['status', false],
    ['status', true],
  ] as const)('prints a removal that works for %s (dirty: %s)', async (command, dirty) => {
    const { io, repo, store } = fixture([{ ...build, worktree: WORKTREE }])
    sh(repo, 'git', ['worktree', 'add', '--quiet', '-b', BRANCH, WORKTREE])
    const dir = join(repo, WORKTREE)
    if (dirty) {
      writeFileSync(join(dir, 'README.md'), 'unfinished\n')
      writeFileSync(join(dir, 'draft.txt'), 'notes\n')
    }
    if (command === 'release') {
      appendEvent(store, SLUG, repo, { ...commit, commit: sh(dir, 'git', ['rev-parse', 'HEAD']) })
      appendEvent(store, SLUG, repo, opened)
    }
    if (command === 'status')
      appendEvent(store, SLUG, repo, { type: 'run.dropped', reason: REASON })
    const args =
      command === 'drop'
        ? ['drop', SLUG, REASON]
        : command === 'release'
          ? ['release', SLUG]
          : ['status']
    const env = {
      FAKE_GH_VIEW: JSON.stringify({
        state: 'MERGED',
        title: 'Trim names',
        ...PR,
        mergeCommit: { oid: 'abc' },
        mergedAt: '2026-12-01T10:00:00Z',
      }),
    }
    const out = io(env)
    expect(await run(args, out), out.stderr.join('\n')).toBe(0)
    const output = out.stdout.join('\n')
    const removal = `wl clean ${SLUG}${dirty ? ' --discard' : ''}`
    expect(output).toContain(removal)
    expect(output).not.toMatch(/git (worktree remove|branch -D)/)
    expect(
      output.includes(
        'The worktree holds 2 uncommitted files, which removing it discards: README.md, draft.txt.',
      ),
    ).toBe(dirty)
    const json = io(env)
    expect(await run([...args, '--json'], json)).toBe(0)
    const payload = JSON.parse(json.stdout.join(''))
    const legacy = `git worktree remove${dirty ? ' --force' : ''} ${WORKTREE}`
    if (command === 'drop')
      expect(payload.cleanup).toMatchObject({
        uncommitted: dirty ? ['README.md', 'draft.txt'] : [],
        removeWorktree: legacy,
        deleteLocalBranch: `git branch -D ${BRANCH}`,
        clean: removal,
      })
    if (command === 'release') expect(payload.repository.clean).toBe(removal)
    if (command === 'status')
      expect(payload.leftoverWorktrees).toMatchObject([{ command: legacy, clean: removal }])
    expect(existsSync(dir)).toBe(true)
    expect(await run(removal.split(' ').slice(1), io(env))).toBe(0)
    expect(existsSync(dir)).toBe(false)
    expect(branchExists(repo, BRANCH)).toBe(false)
  })

  it('names the switch before deleting an in-checkout build branch', async () => {
    const { io, repo } = fixture([build])
    sh(repo, 'git', ['switch', '--quiet', '-c', BRANCH])
    const out = io()
    expect(await run(['drop', SLUG, REASON], out)).toBe(0)
    expect(out.stdout.join('\n').split('\n').slice(-2)).toEqual([
      '  git switch main',
      `  wl clean ${SLUG}`,
    ])
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(BRANCH)
    sh(repo, 'git', ['switch', 'main'])
    expect(await run(['clean', SLUG], io())).toBe(0)
    expect(branchExists(repo, BRANCH)).toBe(false)
  })

  it('keeps abandoned work visible without offering it as the next build', async () => {
    const { io, repo, store, state } = fixture([build, commit, { type: 'build.reopened' }])
    expect(await run(['drop', SLUG, REASON], io())).toBe(0)
    // A check that was already running can finish later without making this run live again.
    appendEvent(store, SLUG, repo, {
      type: 'check.recorded',
      attempt: 1,
      passed: true,
      tree: 't',
      checks: [],
    })
    for (const command of [['build', 'start'], ['plan', 'approve'], ['pr']]) {
      const out = io()
      expect(await run([...command, SLUG], out)).toBe(3)
      expect(out.stderr.join('\n')).toContain(`${SLUG} was dropped.`)
    }
    const status = io()
    expect(await run(['status'], status)).toBe(0)
    expect(status.stdout).toEqual([
      expect.stringMatching(`^${SLUG}  dropped  ${REASON} \\(for .+\\)$`),
    ])
    const next = io()
    expect(await run(['next'], next)).toBe(0)
    // This fixture has no checks and no host, and that is another line.
    expect(next.stdout[0]).toBe('Nothing is in progress here.\n  /wl-plan <idea>')
    expect(next.stdout.join('\n')).not.toContain(SLUG)
    const dropped = state()
    expect(dropped?.phase).toBe('dropped')
    expect(findLessons(dropped ? [dropped] : [], 1)).toEqual([])
    const lessons = io()
    expect(await run(['lessons', '--json'], lessons)).toBe(0)
    expect(JSON.parse(lessons.stdout.join(''))).toMatchObject({ builds: 1, lessons: [] })
    expect(runSteps(readRun(store, SLUG)).map((step) => step.kind)).toEqual([
      'plan',
      'build',
      'follow-up',
      'drop',
    ])
  })
})
