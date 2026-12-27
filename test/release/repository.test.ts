// After a merge, wl release says how to get ready for the next change, and wl build start never
// builds on a base behind origin without saying so (#99).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { type RepositoryState, repositoryLines } from '../../src/release/repository.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { repeatCommittedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { run as sh, tempDir } from '../helpers/temp.js'

const freshBuild = repeatCommittedBuild()

const state = (extra: Partial<RepositoryState>): RepositoryState => ({
  slug: 'collapse-spaces',
  current: 'main',
  branch: 'fix/collapse-spaces',
  base: 'main',
  behind: 0,
  remoteBranch: false,
  localBeyond: null,
  worktree: null,
  ...extra,
})

describe('repositoryLines', () => {
  it.each<[string, Partial<RepositoryState>, string[]]>([
    ['ready for the next change', {}, []],
    [
      'still on the merged branch, with it still on origin',
      { current: 'fix/collapse-spaces', behind: 1, remoteBranch: true },
      [
        'The project is still on fix/collapse-spaces, merged as abcdef1.',
        'To start the next change from main:',
        '  git switch main',
        '  git pull --ff-only',
        'The merged branch is still on origin. To remove it:',
        '  git push origin --delete fix/collapse-spaces',
      ],
    ],
    [
      'on the default branch, behind origin',
      { behind: 2 },
      [
        'main is 2 commits behind origin/main.',
        'To start the next change from main:',
        '  git pull --ff-only',
      ],
    ],
    [
      'on another branch, with the default branch behind origin',
      { current: 'docs/notes', behind: 1 },
      [
        'main is 1 commit behind origin/main.',
        'To start the next change from main:',
        '  git switch main',
        '  git pull --ff-only',
      ],
    ],
    ['origin unreachable', { behind: null, remoteBranch: null }, []],
    [
      'the local branch holding only the merge',
      { localBeyond: [] },
      ['To clean up the local build:', '  wl clean collapse-spaces'],
    ],
    [
      'the local branch with commits the build did not record',
      { localBeyond: ['1234567 try a wider layout'] },
      [
        'The merged branch is still here, with 1 commit the build did not record. Look at them before removing it:',
        '  1234567 try a wider layout',
      ],
    ],
  ])('%s', (_name, extra, lines) => {
    expect(repositoryLines(state(extra), 'abcdef1234567890')).toEqual(lines)
  })
})

/** Puts a commit on origin's main that the local repository does not have. */
function advanceOrigin(remote: string) {
  const clone = join(tempDir('wl-clone-'), 'clone')
  sh(tempDir(), 'git', ['clone', '--quiet', remote, clone])
  writeFileSync(join(clone, 'NEWS.md'), 'merged elsewhere\n')
  sh(clone, 'git', ['add', '-A'])
  sh(clone, 'git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'news'])
  sh(clone, 'git', ['push', '--quiet', 'origin', 'HEAD:main'])
}

describe('wl release after a merge', () => {
  it.each([false, true])(
    'prints runnable cleanup and preserves extra commits when present: %s',
    async (extra) => {
      const { io, repo, remote, store } = await freshBuild()
      expect(await run(['pr', SLUG], io())).toBe(0)
      sh(repo, 'git', ['push', '--quiet', '--set-upstream', 'origin', 'main:main'])
      advanceOrigin(remote)
      const branch = findRun(store, repo, SLUG)?.branch ?? ''
      const head = sh(repo, 'git', ['rev-parse', 'HEAD'])
      const merged = JSON.stringify({
        state: 'MERGED',
        title: 'fix(titles): collapse repeated spaces',
        url: 'https://github.com/example/fixture/pull/7',
        mergedAt: '2026-12-01T09:30:00Z',
        mergeCommit: { oid: 'abcdef1234567890' },
        headRefOid: head,
      })
      const out = io({ FAKE_GH_VIEW: merged })
      expect(await run(['release', SLUG], out)).toBe(0)
      expect(out.stdout.join('\n')).toContain(
        [
          `The project is still on ${branch}, merged as abcdef1.`,
          'To start the next change from main:',
          '  git switch main',
          '  git pull --ff-only',
          'To clean up the local build:',
          `  wl clean ${SLUG}`,
          'The merged branch is still on origin. To remove it:',
          `  git push origin --delete ${branch}`,
          `Next: once the change has had time to show its effect, /wl-learn ${SLUG}`,
        ].join('\n'),
      )
      const json = io({ FAKE_GH_VIEW: merged })
      expect(await run(['release', SLUG, '--json'], json)).toBe(0)
      expect(JSON.parse(json.stdout.join('')).repository).toEqual({
        onMergedBranch: true,
        behind: 1,
        remoteBranch: true,
        localBranch: 'merged',
        clean: `wl clean ${SLUG}`,
      })
      expect(findRun(store, repo, SLUG)?.merge?.head).toBe(head)
      // Reporting changes nothing: the project stays where it was.
      expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(branch)

      if (!extra) {
        for (const command of out.stdout
          .join('\n')
          .split('\n')
          .filter((line) => /^ {2}(git|wl) /.test(line))) {
          const [bin, ...args] = command.trim().split(' ')
          if (bin === 'wl') expect(await run(args, io())).toBe(0)
          else sh(repo, 'git', args)
        }
        const clean = io()
        expect(await run(['clean', SLUG], clean)).toBe(0)
        expect(clean.stdout).toEqual([`Nothing to clean for ${SLUG}.`])
        expect(sh(repo, 'git', ['branch', '--show-current'])).toBe('main')
        return
      }

      // A commit the build never recorded makes the branch unsafe to delete without a look.
      writeFileSync(join(repo, 'NOTES.md'), 'later\n')
      sh(repo, 'git', ['add', 'NOTES.md'])
      sh(repo, 'git', [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@t',
        'commit',
        '--quiet',
        '-m',
        'keep notes',
      ])
      const ahead = io({ FAKE_GH_VIEW: merged })
      expect(await run(['release', SLUG], ahead)).toBe(0)
      const text = ahead.stdout.join('\n')
      expect(text).toMatch(
        /The merged branch is still here, with 1 commit the build did not record\. Look at them before removing it:\n {2}[0-9a-f]{7} keep notes\n/,
      )
      expect(text).not.toContain(`wl clean ${SLUG}`)

      // Once the branch is gone, nothing is said about it.
      sh(repo, 'git', ['switch', '--quiet', 'main'])
      sh(repo, 'git', ['branch', '--quiet', '-D', branch])
      const gone = io({ FAKE_GH_VIEW: merged })
      expect(await run(['release', SLUG, '--json'], gone)).toBe(0)
      expect(JSON.parse(gone.stdout.join('')).repository.localBranch).toBeNull()
    },
  )
})

describe('wl build start on a stale base', () => {
  /** A repository with an approved spec, its main pushed to a bare origin. */
  async function approved() {
    const { io, repo, remote } = await freshBuild()
    sh(repo, 'git', ['switch', '--quiet', 'main'])
    sh(repo, 'git', ['push', '--quiet', 'origin', 'main:main'])
    const next = 'trim-titles-twice'
    expect(await run(['plan', 'start', next, '--type', 'fix', 'Trim titles twice'], io())).toBe(0)
    writeFileSync(specPath(repo, next), SPEC.replaceAll(SLUG, next))
    expect(await run(['plan', 'approve', next], io())).toBe(0)
    return { io, repo, remote, next }
  }

  it('refuses when the default branch is behind origin, and starts nothing', async () => {
    const { io, repo, remote, next } = await approved()
    advanceOrigin(remote)
    const out = io()
    expect(await run(['build', 'start', next], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `main is 1 commit behind origin/main.\nNext: ask the person to run git pull --ff-only on main, then wl build start ${next}.`,
    )
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe('main')
  })

  it('goes on with a warning when origin cannot be reached', async () => {
    const { io, repo, next } = await approved()
    sh(repo, 'git', ['remote', 'set-url', 'origin', join(tempDir(), 'gone.git')])
    const out = io()
    expect(await run(['build', 'start', next], out)).toBe(0)
    expect(out.stderr.join('')).toContain('Could not reach origin to compare main (')
    expect(out.stderr.join('')).toContain('); building on the local main.')
  })
})
