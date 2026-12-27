// An agreed goal whose attempts go through a plan, a build and a merge with the real commands (#605).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { fakeGh } from '../helpers/flow.js'
import { repeatFixture, run, tempDir, WITHOUT_TRIAL } from '../helpers/temp.js'
import { agreedGoal, GOAL } from './fixture.js'
import type { GoalParts } from './goal-text.js'

const SUCCESS = `- [ ] Light — checked by metric "page-weight" at most 200
- [ ] Nothing breaks — checked by metric "page-errors" at most 0`

export const attemptSpec = (slug: string, { gain = 'About 90 KB.', success = '' } = {}) => `---
slug: ${slug}
status: draft
---
# Try ${slug}

## Goal
The home page loads less with ${slug}.

## Expected gain
${gain}

## Acceptance criteria
- [ ] The title is trimmed — checked by test "trims titles"

## Out of scope
- Other pages.
${success ? `\n## Success\n${success}\n` : ''}
## Checks
npm test

## Open questions
`

export async function goalWithAttempts(
  parts?: GoalParts,
  { files = {}, settings = {}, command = 'cat page-weight' } = {} as {
    files?: Record<string, string>
    settings?: Record<string, unknown>
    command?: string
  },
) {
  const project = await agreedGoal(
    parts,
    {
      '.wholeloop/config.json': JSON.stringify({
        ...{ worktrees: 'off', ...WITHOUT_TRIAL, checkpoints: 'D+7' },
        checks: [{ name: 'test', command: 'node titles.test.js' }],
        ...settings,
      }),
      'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node titles.test.js' } }),
      'titles.test.js':
        "require('node:test').test('trims titles', () => require('node:assert').equal(' a '.trim(), 'a'))\n",
      ...files,
    },
    command,
  )
  const { repo, store, env, invoke } = project
  const gh = fakeGh()
  env.PATH = `${gh.bin}${delimiter}${env.PATH}`
  const remote = join(tempDir('wl-remote-'), 'origin.git')
  mkdirSync(remote)
  run(remote, 'git', ['init', '--quiet', '--template=', '--bare', '--initial-branch=main'])
  run(repo, 'git', ['remote', 'add', 'origin', remote])
  run(repo, 'git', ['push', '--quiet', 'origin', 'main'])
  const must = async (...args: string[]) => {
    const { code, out, err } = await invoke(...args)
    if (code) throw new Error(`${args.join(' ')}: ${out}\n${err}`)
    return out
  }
  const write = (changed: Record<string, string>) => {
    for (const [name, text] of Object.entries(changed)) {
      mkdirSync(dirname(join(repo, name)), { recursive: true })
      writeFileSync(join(repo, name), text)
    }
  }
  return {
    ...project,
    ...{ remote, gh, must },
    files: write,
    run: (slug: string) => findRun(store, repo, slug),
    eventsOf: (slug: string) => readRun(store, findRun(store, repo, slug)?.id ?? ''),
    body: () => readFileSync(join(gh.bin, 'body.md'), 'utf8'),
    /** A plan for the goal, approved and with its files changed, before its first check. */
    async build(slug: string, changed: Record<string, string>) {
      run(repo, 'git', ['switch', '--quiet', 'main'])
      const brief = await must(
        'plan',
        'start',
        slug,
        '--for',
        GOAL,
        '--type',
        'feat',
        `Try ${slug}`,
      )
      const release = parts?.read?.includes('release') ? { success: SUCCESS } : {}
      writeFileSync(specPath(repo, slug), attemptSpec(slug, release))
      await must('plan', 'approve', slug)
      await must('build', 'start', slug)
      write(changed)
      return brief
    },
    check: (slug: string, ...more: string[]) => invoke('check', '--for', slug, ...more),
    commitBuild: (slug: string) =>
      must('build', 'commit', slug, '--message', `feat(page): try ${slug}`),
    /** On the clock of the project: with the real one, a number is due or not by the day of the run. */
    async merge(slug: string, daysAgo = 0) {
      const branch = run(repo, 'git', ['branch', '--show-current'])
      await must('pr', slug)
      run(repo, 'git', ['switch', '--quiet', 'main'])
      run(repo, 'git', ['merge', '--quiet', '--ff-only', branch])
      run(repo, 'git', ['push', '--quiet', 'origin', 'main'])
      env.FAKE_GH_VIEW = JSON.stringify({
        ...{ state: 'MERGED', title: 'x', url: 'https://github.com/example/fixture/pull/7' },
        mergedAt: new Date(project.now() - daysAgo * 864e5).toISOString(),
        mergeCommit: { oid: run(repo, 'git', ['rev-parse', 'HEAD']) },
      })
      const out = await must('release', slug)
      delete env.FAKE_GH_VIEW
      return out
    },
  }
}

export const repeatGoal = (...options: Parameters<typeof goalWithAttempts>) =>
  repeatFixture(
    () => goalWithAttempts(...options),
    ({ repo, remote, store, gh }) => [repo, remote, store, gh.bin],
  )

export type Project = Awaited<ReturnType<typeof goalWithAttempts>>

/** One attempt, up to its check. */
export const tryOnce = async (project: Project, slug: string, weight: number) => {
  const brief = await project.build(slug, { 'page-weight': `${weight} KB\n` })
  await project.check(slug)
  return brief
}
export const back = ({ repo }: Project) => run(repo, 'git', ['switch', '--quiet', 'main'])
