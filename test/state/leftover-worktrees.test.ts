// Status and doctor list registered worktrees that the run no longer needs, with their commands.
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import type { NewEvent } from '../../src/state/events.js'
import { appendEvent } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const ROOT = '.wholeloop/worktrees'
const PR = { url: 'https://example.invalid/pr/1', number: 1 }
const merge: NewEvent = {
  type: 'pr.merged',
  ...PR,
  commit: 'abc',
  mergedAt: '2026-12-01T10:00:00Z',
}
const ended: [string, NewEvent[]][] = [
  ['released', [merge]],
  ['learned', [merge, { type: 'learn.recorded', decision: 'keep', success: [] }]],
  ['closed', [{ type: 'pr.closed', ...PR }]],
  ['dropped', [{ type: 'run.dropped', reason: 'No longer needed.' }]],
]

describe('leftover worktrees', () => {
  it('only lists finished and unowned worktrees in the worktrees folder, in status and doctor', async () => {
    const repo = tempRepo()
    const store = tempDir()
    const env = { WHOLELOOP_HOME: store, HOME: tempDir() }
    const tree = (name: string, branch: string) =>
      sh(repo, 'git', ['worktree', 'add', '--quiet', '-b', branch, name])
    for (const [phase, tail] of [...ended, ['building', []] as [string, NewEvent[]]]) {
      const slug = `${phase}-slice`
      const branch = `feat/${slug}`
      const worktree = `${ROOT}/${slug}`
      tree(worktree, branch)
      appendEvent(store, slug, repo, { type: 'plan.started', slug })
      appendEvent(store, slug, repo, {
        type: 'build.started',
        branch,
        worktree,
        base: 'main',
        limit: 3,
      })
      for (const event of tail) appendEvent(store, slug, repo, event)
    }
    const orphan = `${ROOT}/orphan tree`
    tree(orphan, 'orphan')
    tree('other-worktree', 'other')
    mkdirSync(join(repo, ROOT, 'loose-directory'))

    const expected: { path: string; command: string; clean?: string }[] = [
      ...ended.map(([phase]) => {
        const path = `${ROOT}/${phase}-slice`
        return {
          path,
          command: `git worktree remove ${path}`,
          ...(phase === 'closed' ? {} : { clean: `wl clean ${phase}-slice` }),
        }
      }),
      { path: orphan, command: `git worktree remove '${orphan}'` },
    ]
    for (const cmd of ['status', 'doctor']) {
      const human = memoryIo(repo, env)
      await run(cmd === 'doctor' ? [cmd, '--all'] : [cmd], human)
      expect(
        human.stdout
          .join('\n')
          .split('\n')
          .filter((line) => line.startsWith('Leftover worktree '))
          .sort(),
      ).toEqual(
        expected
          .map(
            ({ path, command, clean }) =>
              `Leftover worktree ${path}: ${cmd === 'doctor' ? command : (clean ?? 'review it before removing it.')}`,
          )
          .sort(),
      )
      const json = memoryIo(repo, env)
      await run([cmd, '--json'], json)
      const leftovers = JSON.parse(json.stdout.join('')).leftoverWorktrees as {
        path: string
        command: string
      }[]
      expect(leftovers).toHaveLength(expected.length)
      expect(leftovers).toEqual(expect.arrayContaining(expected))
    }
    for (const item of expected) expect(existsSync(join(repo, item.path))).toBe(true)
    expect(existsSync(join(repo, ROOT, 'building-slice'))).toBe(true)

    const inside = memoryIo(join(repo, ROOT, 'building-slice'), env)
    expect(await run(['status'], inside)).toBe(0)
    const path = join(repo, orphan)
    expect(inside.stdout.join('\n')).toContain(
      `Leftover worktree ${path}: review it before removing it.`,
    )
  })

  it('lists an unowned worktree in a repository with no recorded runs', async () => {
    const repo = tempRepo()
    const path = `${ROOT}/orphan`
    sh(repo, 'git', ['worktree', 'add', '--quiet', '--detach', path])
    const io = memoryIo(repo, { WHOLELOOP_HOME: tempDir() })
    expect(await run(['status'], io)).toBe(0)
    expect(io.stdout).toContain(`Leftover worktree ${path}: review it before removing it.`)
  })
})
