import { appendFileSync, chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { workingTree } from '../../src/build/tree.js'
import { NO_CHECKS } from '../../src/check/command.js'
import type { Approvals } from '../../src/check/config.js'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/plan/workspace.js'
import { findRun } from '../../src/state/runs.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { IN_CHECKOUT, repeatFixture, run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'collapse-spaces-in-titles'
const spec = `---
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
const failing = 'module.exports = (value) => value.trim()\n'
const fixed = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"
// The base passes its checks; the build adds the spec's test, which fails until the fix lands.
const tests = (...cases: string[]) =>
  [
    "const { test } = require('node:test')",
    "const assert = require('node:assert/strict')",
    "const title = require('./titles.js')",
    "test('trims titles', () => assert.equal(title(' a '), 'a'))",
    ...cases,
    '',
  ].join('\n')
const collapseTest = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
const addSpecTest = (repo: string) =>
  writeFileSync(join(repo, 'titles.test.js'), tests(collapseTest))

async function prepareApprovedBuild(
  options: { approve?: boolean; approvals?: Approvals; detectChecks?: boolean } = {},
) {
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      worktrees: 'off',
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

const approvedBuild = repeatFixture(prepareApprovedBuild, ({ repo, store }) => [repo, store])
const detectedBuild = repeatFixture(
  () => prepareApprovedBuild({ detectChecks: true }),
  ({ repo, store }) => [repo, store],
)

describe('wl build start', () => {
  it('refuses a spec that is not approved', async () => {
    const { io } = await prepareApprovedBuild({ approve: false })
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `${SLUG} is not approved yet.\nNext: ask the person to approve the spec, then run wl plan approve ${SLUG}.`,
    )
  })

  it('refuses a spec edited after approval', async () => {
    const { repo, io } = await approvedBuild()
    appendFileSync(specPath(repo, SLUG), '\nOne more thought.\n')
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toContain('changed after approval')
  })

  it('refuses uncommitted changes and a branch other than the default', async () => {
    const { repo, io } = await approvedBuild()
    writeFileSync(join(repo, 'scratch.txt'), 'x')
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    sh(repo, 'git', ['add', 'scratch.txt'])
    sh(repo, 'git', ['commit', '-qm', 'scratch'])
    sh(repo, 'git', ['switch', '-qc', 'elsewhere'])
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `A build starts from main or resumes on feat/${SLUG}, and the current branch is neither.\nNext: ask the person to switch to main.`,
    )
  })

  it('creates the branch, records build.started once, and resumes', async () => {
    const { repo, io, state } = await approvedBuild()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(`feat/${SLUG}`)
    expect(state()).toMatchObject({ phase: 'building', branch: `feat/${SLUG}`, limit: 3 })
    const again = io()
    expect(await run(['build', 'start', SLUG], again)).toBe(0)
    expect(again.stdout.join('')).toContain(`Resumed ${SLUG}`)
    sh(repo, 'git', ['switch', '-q', 'main'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(`feat/${SLUG}`)
  })
})

describe('checking the base', () => {
  const planAnother = async (repo: string, io: () => ReturnType<typeof memoryIo>) => {
    const other = 'tidy-titles'
    await run(['plan', 'start', 'tidy-titles', 'Tidy titles'], io())
    writeFileSync(specPath(repo, other), spec.replaceAll(SLUG, other))
    expect(await run(['plan', 'approve', other], io())).toBe(0)
    return other
  }

  it('refuses a failing base before creating anything, without spending an attempt', async () => {
    const { repo, io, state } = await approvedBuild()
    addSpecTest(repo)
    sh(repo, 'git', ['commit', '-qam', 'a test that fails on the base'])
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    const message = out.stderr.join('\n')
    expect(message).toMatch(/^The base already fails its checks, before any change:\n✗ test/)
    expect(message).toContain('collapses spaces')
    expect(message).toContain(
      `Options:\n- Fix the base first, in its own change, then run wl build start ${SLUG} again.`,
    )
    expect(sh(repo, 'git', ['branch', '--list', `feat/${SLUG}`])).toBe('')
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe('main')
    expect(state()).toMatchObject({
      phase: 'approved',
      attempts: 0,
      baseline: {
        passed: false,
        checks: [{ name: 'test', command: 'node titles.test.js', passed: false }],
      },
    })
    const plan = io()
    await run(['plan', 'start', 'another-idea', 'Another idea'], plan)
    expect(plan.stdout.join('\n')).toMatch(
      /Base: failing \(test\), checked \d{4}-\d\d-\d\d \d\d:\d\d UTC\./,
    )
  })

  it('records a passing base, then reuses it for the same tree and checks', async () => {
    const count = join(tempDir(), 'count')
    const { repo, io, state } = await approvedBuild()
    writeFileSync(
      join(repo, '.wholeloop', 'config.json'),
      JSON.stringify({
        checks: [{ name: 'test', command: `echo run >> ${count} && node --test` }],
      }),
    )
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare checks'])
    const runs = () => readFileSync(count, 'utf8').trim().split('\n').length

    const first = io()
    expect(await run(['build', 'start', SLUG], first)).toBe(0)
    expect(first.stdout.join('\n')).toContain('Base: all checks pass.')
    expect(state()).toMatchObject({ attempts: 0, baseline: { passed: true } })
    expect(runs()).toBe(1)

    sh(repo, 'git', ['switch', '-q', 'main'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    expect(runs()).toBe(1)

    sh(repo, 'git', ['switch', '-q', 'main'])
    const plan = io()
    const other = await planAnother(repo, () => plan)
    expect(plan.stdout.join('\n')).toMatch(/Base: all checks pass \(checked .+ UTC\)\./)
    const reused = io()
    expect(await run(['build', 'start', other], reused)).toBe(0)
    expect(reused.stdout.join('\n')).toMatch(/Base: all checks pass \(checked .+ UTC\)\./)
    expect(runs()).toBe(1)
  })

  it('runs the base again with --recheck-base', async () => {
    const count = join(tempDir(), 'count')
    const { repo, io } = await approvedBuild()
    writeFileSync(
      join(repo, '.wholeloop', 'config.json'),
      JSON.stringify({
        checks: [{ name: 'test', command: `echo run >> ${count} && node --test` }],
      }),
    )
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare checks'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    sh(repo, 'git', ['switch', '-q', 'main'])
    const other = await planAnother(repo, io)
    expect(await run(['build', 'start', other, '--recheck-base'], io())).toBe(0)
    expect(readFileSync(count, 'utf8').trim().split('\n')).toHaveLength(2)
  })
})

describe('declaring the checks before a build', () => {
  it('commits a lone config change on its own, keeping it out of the build commit', async () => {
    const { repo, io, state } = await detectedBuild()
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'fixture' }))
    sh(repo, 'git', ['commit', '-qam', 'drop scripts'])
    const missing = io()
    expect(await run(['build', 'start', SLUG], missing)).toBe(3)
    expect(missing.stderr.join('')).toBe(NO_CHECKS)

    expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0)
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    const out = io()
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], out)).toBe(0)
    const configCommit = sh(repo, 'git', ['rev-parse', 'HEAD'])
    expect(out.stdout.join('\n')).toContain(
      `Committed .wholeloop/config.json on its own as ${configCommit.slice(0, 7)}: chore(wholeloop): declare the checks for this project.`,
    )
    expect(sh(repo, 'git', ['log', '-1', '--format=%s'])).toBe(
      'chore(wholeloop): declare the checks for this project',
    )
    expect(sh(repo, 'git', ['show', '--name-only', '--format=', 'HEAD'])).toBe(
      '.wholeloop/config.json',
    )
    expect(state()?.base).toBe(sh(repo, 'git', ['rev-parse', 'main']))

    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    expect(sh(repo, 'git', ['show', '--name-only', '--format=', 'HEAD'])).toBe(
      'titles.js\ntitles.test.js',
    )
  })

  it('names the settings a config commit changes, and leaves the checks out of it (#247)', async () => {
    const { repo, io } = await detectedBuild()
    expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0)
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare checks'])
    expect(await run(['config', 'set', 'site', 'https://example.com'], io())).toBe(0)
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    const out = io()
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], out)).toBe(0)
    expect(sh(repo, 'git', ['log', '-1', '--format=%B'])).toBe(
      'chore(wholeloop): update the site setting\n\nSettings changed:\n\n- site: https://example.com',
    )
    expect(out.stdout.join('\n')).toContain(': chore(wholeloop): update the site setting.')
  })

  it('still refuses other uncommitted changes next to the config', async () => {
    const { repo, io } = await detectedBuild()
    expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0)
    writeFileSync(join(repo, 'scratch.txt'), 'x')
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    const out = io()
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], out)).toBe(3)
    expect(out.stderr.join('')).toContain('There are uncommitted changes.')
  })
})

describe('what wl build finish shows', () => {
  it('lists exactly what will be committed, new files included, after a rebase onto another branch', async () => {
    const { repo, io } = await approvedBuild()
    sh(repo, 'git', ['switch', '-qc', 'side'])
    writeFileSync(join(repo, 'other.txt'), 'unrelated\n')
    sh(repo, 'git', ['add', 'other.txt'])
    sh(repo, 'git', ['commit', '-qm', 'fix: an unrelated change'])
    const side = sh(repo, 'git', ['rev-parse', 'HEAD'])
    sh(repo, 'git', ['switch', '-q', 'main'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    writeFileSync(join(repo, 'notes.md'), 'new file\n')
    sh(repo, 'git', ['rebase', '-q', '--autostash', 'side'])
    expect(await run(['check', '--for', SLUG], io())).toBe(0)

    const out = io()
    expect(await run(['build', 'finish', SLUG], out)).toBe(0)
    const text = out.stdout.join('\n')
    for (const file of ['notes.md', 'titles.js', 'titles.test.js']) expect(text).toContain(file)
    expect(text).not.toContain('other.txt')
    expect(text).toContain(
      `Also on this branch, not made by wl:\n  ${side.slice(0, 7)} fix: an unrelated change`,
    )

    const json = io()
    await run(['build', 'finish', SLUG, '--json'], json)
    const payload = JSON.parse(json.stdout.join(''))
    expect(payload.files.map((file: { path: string }) => file.path)).toEqual([
      'notes.md',
      'titles.js',
      'titles.test.js',
    ])
    expect(payload.files[0]).toEqual({ path: 'notes.md', status: 'A', insertions: 1, deletions: 0 })
    expect(payload.otherCommits).toEqual([{ sha: side, subject: 'fix: an unrelated change' }])

    sh(repo, 'git', ['switch', '-q', 'main'])
    sh(repo, 'git', ['merge', '-q', '--ff-only', 'side'])
    sh(repo, 'git', ['switch', '-q', `feat/${SLUG}`])
    const moved = io()
    await run(['build', 'finish', SLUG], moved)
    expect(moved.stdout.join('\n')).not.toContain('Also on this branch')
  })

  it('does not count the commit that declared the checks as another commit', async () => {
    const { repo, io } = await detectedBuild()
    expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0)
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], io())).toBe(0)
    writeFileSync(join(repo, 'titles.js'), fixed)
    await run(['check', '--for', SLUG], io())
    const out = io()
    await run(['build', 'finish', SLUG], out)
    expect(out.stdout.join('\n')).not.toContain('Also on this branch')
    expect(out.stdout.join('\n')).not.toContain('config.json')
  })
})

describe('build branches', () => {
  it('refuses a branch pattern that gives an invalid branch name', async () => {
    const { repo, io } = await approvedBuild()
    writeFileSync(
      join(repo, '.wholeloop', 'config.json'),
      JSON.stringify({
        branch: '{type}..{slug}',
        checks: [{ name: 'test', command: 'node --test' }],
      }),
    )
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'pattern'])
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `The branch pattern "{type}..{slug}" gives "feat..${SLUG}", which is not a valid branch name.\nNext: ask the person to fix "branch" in .wholeloop/config.json.`,
    )
  })

  it('keeps the recorded branch when the pattern changes mid-build', async () => {
    const { repo, io, state } = await approvedBuild()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    writeFileSync(
      join(repo, '.wholeloop', 'config.json'),
      JSON.stringify({
        branch: 'other/{slug}',
        checks: [{ name: 'test', command: 'node --test' }],
      }),
    )
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(await run(['build', 'finish', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(`feat/${SLUG}`)
    expect(state()).toMatchObject({ phase: 'committed', branch: `feat/${SLUG}` })
  })
})

describe('a refused wl build start', () => {
  const noScripts = JSON.stringify({ name: 'fixture' })
  const commitAll = (repo: string, message: string) => {
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', message])
  }
  type Context = Awaited<ReturnType<typeof approvedBuild>>
  const cases: [string, number, (context: Context) => Promise<string[]>][] = [
    [
      'a spec edited after approval',
      3,
      async ({ repo }) => {
        appendFileSync(specPath(repo, SLUG), '\nOne more thought.\n')
        return ['build', 'start', SLUG]
      },
    ],
    ['an invalid limit', 2, async () => ['build', 'start', SLUG, '--limit', '0']],
    [
      'uncommitted changes',
      3,
      async ({ repo }) => {
        writeFileSync(join(repo, 'scratch.txt'), 'x')
        return ['build', 'start', SLUG]
      },
    ],
    [
      'another branch',
      3,
      async ({ repo }) => {
        sh(repo, 'git', ['switch', '-qc', 'elsewhere'])
        return ['build', 'start', SLUG]
      },
    ],
    [
      'no checks to run',
      3,
      async ({ repo }) => {
        writeFileSync(join(repo, 'package.json'), noScripts)
        commitAll(repo, 'drop scripts')
        return ['build', 'start', SLUG]
      },
    ],
    [
      'no checks when resuming with a new limit',
      3,
      async ({ repo, io }) => {
        await run(['build', 'start', SLUG], io())
        writeFileSync(join(repo, 'package.json'), noScripts)
        return ['build', 'start', SLUG, '--limit', '5']
      },
    ],
  ]

  it.each(cases)('on %s changes nothing', async (name, code, arrange) => {
    const context = await (name.startsWith('no checks') ? detectedBuild() : approvedBuild())
    const { repo, store, state } = context
    const args = await arrange(context)
    const events = join(store, 'runs', state()?.id ?? '', 'events.jsonl')
    const before = {
      events: readFileSync(events, 'utf8'),
      branch: sh(repo, 'git', ['branch', '--show-current']),
      branches: sh(repo, 'git', ['branch', '--list']),
      status: sh(repo, 'git', ['status', '--porcelain']),
    }
    const out = context.io()
    expect(await run(args, out)).toBe(code)
    expect(out.stderr.join('')).not.toBe('')
    expect({
      events: readFileSync(events, 'utf8'),
      branch: sh(repo, 'git', ['branch', '--show-current']),
      branches: sh(repo, 'git', ['branch', '--list']),
      status: sh(repo, 'git', ['status', '--porcelain']),
    }).toEqual(before)
  })
})

describe('wl check --for', () => {
  it('records attempts and enforces the limit in the core', async () => {
    const { repo, io, state } = await approvedBuild()
    await run(['build', 'start', SLUG, '--limit', '2'], io())
    addSpecTest(repo)
    expect(await run(['check', '--for', SLUG], io())).toBe(1)
    const second = io()
    expect(await run(['check', '--for', SLUG], second)).toBe(1)
    expect(second.stdout.join('\n')).toContain('Attempt 2 of 2.')
    expect(state()?.phase).toBe('blocked')
    const refused = io()
    expect(await run(['check', '--for', SLUG], refused)).toBe(3)
    expect(refused.stderr.join('')).toContain('Attempt limit (2) reached')
    const status = io()
    await run(['status'], status)
    expect(status.stdout.join('')).toContain('blocked')
    expect(await run(['build', 'start', SLUG, '--limit', '3'], io())).toBe(0)
    expect(state()?.phase).toBe('building')
    expect(await run(['check', '--for', SLUG], io())).toBe(1)
  })

  it('refuses before a build starts and away from the build branch', async () => {
    const { repo, io } = await approvedBuild()
    expect(await run(['check', '--for', SLUG], io())).toBe(3)
    await run(['build', 'start', SLUG], io())
    sh(repo, 'git', ['switch', '-q', 'main'])
    const out = io()
    expect(await run(['check', '--for', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `${SLUG} is built on feat/${SLUG}, not on the current branch.\nNext: wl build start ${SLUG}`,
    )
  })
})

describe('working tree fingerprint', () => {
  it('changes on tracked edits and new files, and ignores ignored files', () => {
    const repo = tempRepo({
      ...IN_CHECKOUT,
      'a.txt': 'a\n',
      '.gitignore': 'ignored.log\n',
    })
    const clean = workingTree(repo)
    writeFileSync(join(repo, 'ignored.log'), 'noise')
    expect(workingTree(repo)).toBe(clean)
    writeFileSync(join(repo, 'new.txt'), 'new')
    const withNew = workingTree(repo)
    expect(withNew).not.toBe(clean)
    writeFileSync(join(repo, 'a.txt'), 'changed\n')
    expect(workingTree(repo)).not.toBe(withNew)
    expect(sh(repo, 'git', ['status', '--porcelain'])).toContain('?? new.txt')
  })
})

describe('wl build finish and commit', () => {
  const preparePassing = async (approvals?: Approvals) => {
    const context = await prepareApprovedBuild({ approvals })
    await run(['build', 'start', SLUG], context.io())
    addSpecTest(context.repo)
    writeFileSync(join(context.repo, 'titles.js'), fixed)
    expect(await run(['check', '--for', SLUG], context.io())).toBe(0)
    return context
  }

  const passing = repeatFixture(preparePassing, ({ repo, store }) => [repo, store])

  it.each([
    ['spec', 'commit'],
    ['none', 'commit'],
    ['spec-and-result', 'approve'],
  ] as const)('reports what to do next under approvals %s', async (approvals, next) => {
    const { io } = await preparePassing(approvals)
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(0)
    const review = `For an independent review first, the person can run /wl-review ${SLUG} in a new session; it reads .wholeloop/work/${SLUG}/change.diff.`
    const commit = `wl build commit ${SLUG} --message "<subject>"`
    expect(finish.stdout.join('\n').split('\n').slice(-2)).toEqual(
      next === 'commit'
        ? [
            review,
            `Next: commit now with ${commit} --why "<paragraph>", then open the pull request with wl pr ${SLUG}.`,
          ]
        : [`Ready to commit once the person approves: ${commit}`, review],
    )
    const json = io()
    expect(await run(['build', 'finish', SLUG, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/build-finish@1',
      next,
    })
  })

  it('finish reports only recorded results', async () => {
    const { repo, io } = await approvedBuild()
    await run(['build', 'start', SLUG], io())
    const none = io()
    expect(await run(['build', 'finish', SLUG], none)).toBe(1)
    expect(none.stdout.join('')).toContain('No checks recorded yet.')
    const json = io()
    expect(await run(['build', 'finish', SLUG, '--json'], json)).toBe(1)
    expect(JSON.parse(json.stdout.join('')).next).toBeNull()
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    const ready = io()
    expect(await run(['build', 'finish', SLUG], ready)).toBe(0)
    expect(ready.stdout.join('\n')).toMatch(/✓ test[\s\S]*titles\.js[\s\S]*Ready to commit/)
  })

  it('writes the change a commit would hold, new files included, for a review', async () => {
    const { repo, io } = await approvedBuild()
    await run(['build', 'start', SLUG], io())
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    writeFileSync(join(repo, 'NOTES.md'), 'Titles collapse inner spaces.\n')
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(0)
    expect(finish.stdout.join('\n')).toContain(
      `For an independent review first, the person can run /wl-review ${SLUG} in a new session; it reads .wholeloop/work/${SLUG}/change.diff.`,
    )
    const change = readFileSync(join(repo, '.wholeloop', 'work', SLUG, 'change.diff'), 'utf8')
    expect(change).toContain('+Titles collapse inner spaces.')
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    const committed = `${sh(repo, 'git', ['diff', '--stat', '--patch', '--no-renames', 'HEAD^', 'HEAD'])}\n`
    expect(change).toBe(committed)

    // After the commit, as when a review comes later under the spec approvals level (#69).
    const after = io()
    expect(await run(['build', 'finish', SLUG], after)).toBe(0)
    const sha = sh(repo, 'git', ['rev-parse', '--short=7', 'HEAD'])
    expect(after.stdout.join('\n')).toContain(
      `Committed as ${sha}. The committed change is in .wholeloop/work/${SLUG}/change.diff, for /wl-review ${SLUG} in a new session.`,
    )
    expect(readFileSync(join(repo, '.wholeloop', 'work', SLUG, 'change.diff'), 'utf8')).toBe(
      committed,
    )
  })

  it('names a file that appeared after the last check, such as a temporary fixture', async () => {
    const { repo, io } = await passing()
    mkdirSync(join(repo, 'data'))
    writeFileSync(join(repo, 'data', 'zz-sample.md'), 'temporary\n')
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(1)
    expect(finish.stdout.join('\n')).toContain(
      `New since then: data/zz-sample.md. A temporary file belongs in .wholeloop/work/${SLUG}/, which is never committed.`,
    )
    const json = io()
    await run(['build', 'finish', SLUG, '--json'], json)
    expect(JSON.parse(json.stdout.join('')).addedSinceCheck).toEqual(['data/zz-sample.md'])
    // The spec's own folder is never part of the change, so files there are never named.
    rmSync(join(repo, 'data'), { recursive: true })
    writeFileSync(join(repo, '.wholeloop', 'work', SLUG, 'sample.md'), 'fine\n')
    const clean = io()
    expect(await run(['build', 'finish', SLUG], clean)).toBe(0)
    expect(clean.stdout.join('\n')).not.toContain('New since then')
  })

  it('refuses to commit after a change made since the last check', async () => {
    const { repo, io } = await passing()
    appendFileSync(join(repo, 'titles.js'), '// tweak\n')
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(1)
    expect(finish.stdout.join('')).toContain('Files changed after the last check')
    const out = io()
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], out),
    ).toBe(3)
    expect(out.stderr.join('')).toContain('Files changed after the last check')
  })

  it.each([
    ['collapse spaces', 'Conventional Commit'],
    [`fix: ${'x'.repeat(70)}`, 'keep it to 72'],
    ['fix: collapse spaces.', 'period'],
  ])('refuses the message %j', async (message, reason) => {
    const { io } = await passing()
    const out = io()
    expect(await run(['build', 'commit', SLUG, '--message', message], out)).toBe(3)
    expect(out.stderr.join('')).toContain(reason)
  })

  it('refuses when the last check failed', async () => {
    const { repo, io } = await approvedBuild()
    await run(['build', 'start', SLUG], io())
    addSpecTest(repo)
    await run(['check', '--for', SLUG], io())
    const out = io()
    expect(await run(['build', 'commit', SLUG, '--message', 'fix: collapse spaces'], out)).toBe(3)
    expect(out.stderr.join('')).toContain('did not pass')
  })

  it('commits exactly the tree that passed, with the goal and checks in the body', async () => {
    const { repo, io, state } = await passing()
    writeFileSync(join(repo, 'ignored.log'), 'not part of the change')
    const out = io()
    expect(
      await run(
        ['build', 'commit', SLUG, '--message', 'fix(titles): collapse repeated spaces'],
        out,
      ),
    ).toBe(0)
    const sha = sh(repo, 'git', ['rev-parse', 'HEAD'])
    expect(out.stdout.join('')).toBe(
      `Committed ${sha.slice(0, 7)} on feat/${SLUG}. Open a pull request with wl pr ${SLUG}.`,
    )
    expect(sh(repo, 'git', ['rev-parse', 'HEAD^{tree}'])).toBe(state()?.lastCheck?.tree)
    expect(sh(repo, 'git', ['log', '-1', '--format=%B'])).toBe(
      'fix(titles): collapse repeated spaces\n\nTitles never contain repeated spaces.\n\nChecks: test passed on attempt 1 of 3. The base passed the same checks\nbefore the change.',
    )
    expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('')
    expect(sh(repo, 'git', ['rev-list', '--count', 'main..HEAD'])).toBe('1')
    expect(state()).toMatchObject({
      phase: 'committed',
      commit: sha,
      committedTree: sh(repo, 'git', ['rev-parse', 'HEAD^{tree}']),
    })
    // Starting it again opens it for a follow-up instead of refusing (#76).
    const again = io()
    expect(await run(['build', 'start', SLUG], again)).toBe(0)
    expect(again.stdout.join('\n')).toContain(`Reopened ${SLUG} on feat/${SLUG} for a follow-up`)
  })

  it('records a commit made by a call that could not record it, without committing twice', async () => {
    const { repo, store, io, state } = await passing()
    const events = join(store, 'runs', state()?.id ?? '', 'events.jsonl')
    const message = 'fix(titles): collapse repeated spaces'
    chmodSync(events, 0o444)
    try {
      expect(await run(['build', 'commit', SLUG, '--message', message], io())).toBe(4)
    } finally {
      chmodSync(events, 0o644)
    }
    const sha = sh(repo, 'git', ['rev-parse', 'HEAD'])
    expect(state()?.phase).toBe('building')

    const other = io()
    expect(await run(['build', 'commit', SLUG, '--message', 'fix: something else'], other)).toBe(3)
    expect(other.stderr.join('')).toMatch(
      new RegExp(`^Nothing to commit: the build of ${SLUG} has no changes\\.\\nNext: `),
    )

    const out = io()
    expect(await run(['build', 'commit', SLUG, '--message', message], out)).toBe(0)
    expect(out.stdout.join('')).toBe(
      `Recorded the existing commit ${sha.slice(0, 7)} on feat/${SLUG}. Open a pull request with wl pr ${SLUG}.`,
    )
    expect(sh(repo, 'git', ['rev-list', '--count', 'main..HEAD'])).toBe('1')
    expect(state()).toMatchObject({ phase: 'committed', commit: sha })
  })
})

describe('formatting before the checks (#259)', () => {
  it('runs the format command, reports what it changed, and checks the formatted tree', async () => {
    const { repo, io } = await approvedBuild()
    expect(
      await run(
        [
          'config',
          'set',
          'format',
          `node -e "require('fs').writeFileSync('titles.js', process.argv[1])" "${fixed.trim()}"`,
        ],
        io(),
      ),
    ).toBe(0)
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare format'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    addSpecTest(repo)
    const out = io()
    expect(await run(['check', '--for', SLUG], out)).toBe(0)
    expect(out.stdout.join('\n')).toMatch(/^Format: node -e .* changed titles\.js\.$/m)
    const again = io()
    expect(await run(['check', '--for', SLUG, '--json'], again)).toBe(0)
    expect(JSON.parse(again.stdout.join('')).format).toMatchObject({ exitCode: 0, changed: [] })
  })

  it('goes on with the checks when the format command fails', async () => {
    const { repo, io } = await approvedBuild()
    expect(await run(['config', 'set', 'format', 'exit 4'], io())).toBe(0)
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare format'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    const out = io()
    expect(await run(['check', '--for', SLUG], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      'Format: exit 4 exited 4; the checks ran on the files as they are.',
    )
  })
})
