// A new plan is offered the checks earlier released work kept next to its spec (#141).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { keptCandidates, keptLines } from '../../src/plan/kept.js'
import type { RunState } from '../../src/state/run-state.js'
import { appendEvent, newRunId, writeRunFile } from '../../src/state/store.js'
import { openWorkFolder } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

/** A released run whose merge changed the given files, with what its folder still holds. */
function released(
  store: string,
  repo: string,
  slug: string,
  title: string,
  files: Record<string, string>,
  folder: string[],
  mergedAt: string,
  sections = '',
) {
  // As wl plan start leaves it: the work folder ignores itself.
  openWorkFolder(repo, slug)
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(repo, name, '..'), { recursive: true })
    writeFileSync(join(repo, name), content)
  }
  sh(repo, 'git', ['add', '-A'])
  sh(repo, 'git', ['commit', '--quiet', '-m', `feat: ${slug}`])
  const commit = sh(repo, 'git', ['rev-parse', 'HEAD'])
  const id = newRunId(slug)
  appendEvent(store, id, repo, { type: 'plan.started', slug, idea: title, workType: 'feat' })
  writeRunFile(store, id, 'spec.md', `---\nslug: ${slug}\n---\n# ${title}\n${sections}`)
  appendEvent(store, id, repo, { type: 'pr.merged', url: 'u', number: 1, commit, mergedAt })
  const dir = join(repo, '.wholeloop', 'work', slug)
  mkdirSync(dir, { recursive: true })
  for (const name of folder) writeFileSync(join(dir, name), '// kept\n')
}

async function planStart(store: string, repo: string, json = false) {
  const io = memoryIo(repo, {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    WHOLELOOP_HOME: store,
  })
  expect(
    await run(['plan', 'start', 'trim-titles', 'Trim titles', ...(json ? ['--json'] : [])], io),
  ).toBe(0)
  return io.stdout.join('\n')
}

describe('checks kept by earlier work', () => {
  it('are listed at plan start, most recent first, with the files each merge changed', async () => {
    const store = tempDir()
    const repo = tempRepo()
    sh(repo, 'git', ['commit', '--quiet', '--allow-empty', '-m', 'base'])
    released(
      store,
      repo,
      'signup-form',
      'Readers can subscribe from any post.',
      {
        'components/Signup.tsx': 'a',
        'lib/subscribe.ts': 'b',
      },
      ['spec.md', 'change.diff', 'check-signup.mjs'],
      '2026-12-01T10:00:00Z',
    )
    released(
      store,
      repo,
      'weekly-digest',
      'A weekly digest',
      {
        'lib/a.ts': '1',
        'lib/b.ts': '2',
        'lib/c.ts': '3',
        'lib/d.ts': '4',
        'lib/e.ts': '5',
        'lib/f.ts': '6',
      },
      ['spec.md', 'check-digest.mjs', 'parse.mjs'],
      '2026-12-05T10:00:00Z',
    )
    released(
      store,
      repo,
      'confirm-email',
      'Confirm email',
      { 'lib/confirm.ts': 'c' },
      ['spec.md', 'change.diff'],
      '2026-12-06T10:00:00Z',
    )
    const text = await planStart(store, repo)
    expect(text).toContain(
      [
        'Checks kept by earlier work here:',
        '- weekly-digest: A weekly digest. Changed lib/a.ts, lib/b.ts, lib/c.ts, lib/d.ts and 2 more. Kept: check-digest.mjs, parse.mjs',
        '- signup-form: Readers can subscribe from any post. Changed components/Signup.tsx, lib/subscribe.ts. Kept: check-signup.mjs',
      ].join('\n'),
    )
    expect(text).not.toContain('confirm-email')
  })

  it('are left out when there are none', async () => {
    expect(await planStart(tempDir(), tempRepo())).not.toContain('Checks kept')
  })

  it('leaves a Success-only script out even when no later change touched its files', () => {
    const runs = [
      { slug: 'list-posts', kind: 'change', merge: { commit: 'a', at: '2026-12-01T10:00:00Z' } },
    ] as RunState[]
    const result = keptCandidates(runs, () => ['live.mjs'], {
      changed: () => ['page.ts'],
      specification: () =>
        '## Success\n- [ ] Posts are reachable — checked by command "node .wholeloop/work/list-posts/live.mjs"',
    })
    expect(result).toEqual({ candidates: [], replaced: [] })
  })

  it('are in the JSON', async () => {
    const store = tempDir()
    const repo = tempRepo()
    released(
      store,
      repo,
      'signup-form',
      'Signup',
      { 'a.ts': 'a' },
      ['check.mjs'],
      '2026-12-01T10:00:00Z',
    )
    const json = JSON.parse(await planStart(store, repo, true))
    expect(json.keptChecks).toEqual([
      { slug: 'signup-form', title: 'Signup', changed: ['a.ts'], kept: ['check.mjs'] },
    ])
  })

  it('list at most five runs', () => {
    const runs = Array.from({ length: 7 }, (_, n) => ({
      slug: `run-${n}`,
      kind: 'change',
      merge: { commit: 'c', at: `2026-12-0${n + 1}T10:00:00Z` },
    })) as RunState[]
    const { candidates: picked } = keptCandidates(runs, () => ['check.mjs'], {
      changed: () => null,
      specification: () => '',
    })
    expect(picked.map((item) => item.run.slug)).toEqual([
      'run-6',
      'run-5',
      'run-4',
      'run-3',
      'run-2',
    ])
    expect(keptLines([{ slug: 'x-y', title: 'X', changed: null, kept: ['c.mjs'] }])).toEqual([
      'Checks kept by earlier work here:',
      '- x-y: X. Kept: c.mjs',
    ])
  })

  it.each([
    ['same files with no reference', ['page.ts'], '', false],
    ['different files', ['other.ts'], '', true],
    ['an unknown merge', null, '', true],
    ['an exact reference', ['page.ts'], 'node ./.wholeloop/work/list-posts/check.mjs', true],
    ['a longer name', ['page.ts'], 'node .wholeloop/work/list-posts/check.mjs.old', false],
  ] as const)(
    'keeps or reports a replaced script with %s (#189)',
    (_case, files, reference, kept) => {
      const runs = [
        { slug: 'list-posts', kind: 'change', merge: { commit: 'a', at: '2026-12-01T10:00:00Z' } },
        { slug: 'rank-posts', kind: 'change', merge: { commit: 'b', at: '2026-12-05T10:00:00Z' } },
      ] as RunState[]
      const { candidates, replaced } = keptCandidates(
        runs,
        (slug) => (slug === 'list-posts' ? ['check.mjs'] : []),
        {
          changed: (run) => (run.slug === 'list-posts' ? ['page.ts'] : files ? [...files] : null),
          specification: () =>
            reference
              ? `## Acceptance criteria\n- [ ] The order is right — checked by command "${reference}"`
              : '',
        },
      )
      expect(candidates.map((item) => item.run.slug)).toEqual(kept ? ['list-posts'] : [])
      expect(keptLines([], replaced)).toEqual(
        kept ? [] : ['Not offered: check.mjs kept by list-posts, replaced by rank-posts.'],
      )
    },
  )

  it.each(['text', 'JSON'])(
    'reports replaced scripts and leaves out production checks in %s',
    async (format) => {
      const store = tempDir()
      const repo = tempRepo()
      released(
        store,
        repo,
        'list-posts',
        'List posts',
        { 'page.ts': 'a' },
        ['old.mjs', 'live.mjs', 'check.mjs'],
        '2026-12-01T10:00:00Z',
        `
## Acceptance criteria
- [ ] Posts are listed — checked by command "node .wholeloop/work/list-posts/check.mjs"

## Success
- [ ] Posts are reachable — checked by command "node .wholeloop/work/list-posts/live.mjs"
- [ ] Posts are listed — checked by command "node .wholeloop/work/list-posts/check.mjs"
`,
      )
      released(
        store,
        repo,
        'rank-posts',
        'Rank posts',
        { 'page.ts': 'b' },
        ['new.mjs'],
        '2026-12-05T10:00:00Z',
        `
## Acceptance criteria
- [ ] Posts are ranked — checked by command "node .wholeloop/work/list-posts/check.mjs"
`,
      )
      const output = await planStart(store, repo, format === 'JSON')
      if (format === 'JSON') {
        expect(JSON.parse(output)).toMatchObject({
          keptChecks: [
            { slug: 'rank-posts', kept: ['new.mjs'] },
            { slug: 'list-posts', kept: ['check.mjs'] },
          ],
          replacedChecks: [{ slug: 'list-posts', script: 'old.mjs', by: 'rank-posts' }],
        })
      } else {
        expect(output).toContain(
          [
            'Checks kept by earlier work here:',
            '- rank-posts: Rank posts. Changed page.ts. Kept: new.mjs',
            '- list-posts: List posts. Changed page.ts. Kept: check.mjs',
            'Not offered: old.mjs kept by list-posts, replaced by rank-posts.',
          ].join('\n'),
        )
      }
      expect(output).not.toContain('live.mjs')
    },
  )
})
