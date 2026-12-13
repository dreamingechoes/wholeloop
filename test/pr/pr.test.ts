import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { committedBuild, repeatCommittedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { run as sh } from '../helpers/temp.js'

const freshBuild = repeatCommittedBuild()

const calls = (log: string) =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as string[])
    : []

describe('wl pr', () => {
  it('says the rehearsal comes next and its result goes in the reply, with Success (#269)', async () => {
    const spec = SPEC.replace(
      '## Out of scope',
      '## Success\n- [ ] Titles read well — checked by command "curl -fsS https://example.com/"\n\n## Out of scope',
    )
    const { io } = await committedBuild({ spec })
    const out = io()
    expect(await run(['pr', SLUG], out)).toBe(0)
    const line = `Next: rehearse its Success checks with wl learn ${SLUG} --rehearse, then tell the person the result in your reply: rehearsed and passed, rehearsed and failed, or not rehearsed and why.`
    expect(out.stdout.join('\n').split('\n')).toContain(line)
    const again = io()
    expect(await run(['pr', SLUG, '--json'], again)).toBe(0)
    expect(JSON.parse(again.stdout.join('')).rehearse).toBe(line)
  })

  it('ends with the recorded next step when there is other work (#190)', async () => {
    const { io, repo, store } = await freshBuild()
    appendEvent(store, 'other', repo, { type: 'plan.started', slug: 'export-csv' })
    const out = io()
    expect(await run(['pr', SLUG], out)).toBe(0)
    expect(out.stdout).toEqual([
      'Opened a draft pull request: https://github.com/example/fixture/pull/7\nNext: wl next, and follow it now.',
    ])
  })

  it('pushes the branch and opens a draft with the spec and the checks', async () => {
    const { repo, remote, store, gh, io } = await freshBuild()
    const out = io()
    expect(await run(['pr', SLUG], out)).toBe(0)
    expect(out.stdout).toEqual([
      'Opened a draft pull request: https://github.com/example/fixture/pull/7',
    ])
    expect(sh(remote, 'git', ['rev-parse', `fix/${SLUG}`])).toBe(
      sh(repo, 'git', ['rev-parse', 'HEAD']),
    )
    const create = calls(gh.log).find((args) => args[1] === 'create') ?? []
    expect(create.slice(0, 9)).toEqual([
      'pr',
      'create',
      '--draft',
      '--base',
      'main',
      '--head',
      `fix/${SLUG}`,
      '--title',
      'fix(titles): collapse repeated spaces',
    ])
    const body = readFileSync(join(gh.bin, 'body.md'), 'utf8')
    expect(body).toMatch(
      /^Titles never contain repeated spaces\.\n\n## Changes\n- `titles\.js`: modified/,
    )
    expect(body).toContain(
      "## Acceptance criteria\n### Verified by wl\n- [x] 'a  b' becomes 'a b' — test \"collapses spaces\" passed in test\n\n## Checks",
    )
    expect(body).toContain('| test | passed |')
    expect(body).toContain('Passed on attempt 1 of 3.')
    expect(body).toContain(
      '<details><summary>Full spec</summary>\n\n---\nslug: collapse-spaces-in-titles\nstatus: approved',
    )
    expect(findRun(store, repo, SLUG)).toMatchObject({ phase: 'in review', pr: { number: 7 } })
    const status = io()
    await run(['status'], status)
    expect(status.stdout.join('')).toContain('in review')
  })

  it('opens a ready pull request with --ready and prints pr@1 with --json', async () => {
    const { gh, io } = await freshBuild()
    const out = io()
    expect(await run(['pr', SLUG, '--ready', '--json'], out)).toBe(0)
    expect(JSON.parse(out.stdout.join(''))).toEqual({
      schema: 'wholeloop/pr@1',
      url: 'https://github.com/example/fixture/pull/7',
      number: 7,
      draft: false,
      existing: false,
      rehearse: null,
    })
    expect(calls(gh.log).find((args) => args[1] === 'create')).not.toContain('--draft')
  })

  it('reports an open pull request instead of opening another', async () => {
    const { gh, io } = await freshBuild()
    const out = io({
      FAKE_GH_EXISTING: '[{"url":"https://github.com/example/fixture/pull/3","number":3}]',
    })
    expect(await run(['pr', SLUG], out)).toBe(0)
    expect(out.stdout).toEqual([
      'A pull request is already open: https://github.com/example/fixture/pull/3',
    ])
    expect(calls(gh.log).some((args) => args[1] === 'create')).toBe(false)
  })

  it.each([
    [
      'marks an open draft ready with --ready',
      true,
      ['--ready'],
      'Marked the pull request ready for review: https://github.com/example/fixture/pull/3',
      true,
    ],
    [
      'leaves a ready pull request as it is',
      false,
      ['--ready'],
      'A pull request is already open and ready for review: https://github.com/example/fixture/pull/3',
      false,
    ],
    [
      'says how to mark an open draft ready',
      true,
      [],
      'A pull request is already open as a draft: https://github.com/example/fixture/pull/3\nTo mark it ready, run wl pr collapse-spaces-in-titles --ready.',
      false,
    ],
  ])('%s', async (_name, isDraft, extra, output, marks) => {
    const { store, repo, gh, io } = await freshBuild()
    const out = io({
      FAKE_GH_EXISTING: JSON.stringify([
        { url: 'https://github.com/example/fixture/pull/3', number: 3, isDraft },
      ]),
    })
    expect(await run(['pr', SLUG, ...extra], out)).toBe(0)
    expect(out.stdout.join('\n')).toBe(output)
    expect(calls(gh.log).some((args) => args[1] === 'ready')).toBe(marks)
    const events = readFileSync(
      join(store, 'runs', findRun(store, repo, SLUG)?.id ?? '', 'events.jsonl'),
      'utf8',
    )
    expect(events.includes('"type":"pr.ready"')).toBe(marks)
    // Running it again changes nothing more.
    if (marks) {
      const again = io({
        FAKE_GH_EXISTING: JSON.stringify([
          { url: 'https://github.com/example/fixture/pull/3', number: 3, isDraft: false },
        ]),
      })
      expect(await run(['pr', SLUG, '--ready'], again)).toBe(0)
      expect(calls(gh.log).filter((args) => args[1] === 'ready')).toHaveLength(1)
    }
  })

  it('refuses with a next step when gh cannot mark the draft ready', async () => {
    const { io } = await freshBuild()
    const out = io({
      FAKE_GH_READY: 'fail',
      FAKE_GH_EXISTING: JSON.stringify([
        { url: 'https://github.com/example/fixture/pull/3', number: 3, isDraft: true },
      ]),
    })
    expect(await run(['pr', SLUG, '--ready'], out)).toBe(3)
    expect(out.stderr.join('').split('\n').at(-1)).toBe(
      `Next: wl pr ${SLUG} --ready, once the cause is fixed.`,
    )
  })

  it('carries the why given at commit into the commit body and the pull request', async () => {
    const why =
      'Repeated spaces made titles hard to scan. Collapsing them in titles.js keeps one rule in one place; a CSS fix was rejected because exports would still repeat them.'
    const { repo, gh, io } = await committedBuild({ why })
    const message = sh(repo, 'git', ['log', '-1', '--format=%B'])
    expect(message.split('\n')[2]).toBe(
      'Repeated spaces made titles hard to scan. Collapsing them in titles.js',
    )
    for (const line of message.split('\n')) expect(line.length).toBeLessThanOrEqual(72)
    expect(await run(['pr', SLUG], io())).toBe(0)
    expect(readFileSync(join(gh.bin, 'body.md'), 'utf8').startsWith(`${why}\n\n## Changes`)).toBe(
      true,
    )
  })

  it('links the issue from the commit and the pull request', async () => {
    const { repo, gh, io } = await committedBuild({ issue: 42 })
    expect(sh(repo, 'git', ['log', '-1', '--format=%B']).split('\n').at(-1)).toBe('Refs #42')
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(`fix/42-${SLUG}`)
    expect(await run(['pr', SLUG], io())).toBe(0)
    const create = calls(gh.log).find((args) => args[1] === 'create') ?? []
    expect(create[create.indexOf('--head') + 1]).toBe(`fix/42-${SLUG}`)
    expect(readFileSync(join(gh.bin, 'body.md'), 'utf8')).toMatch(
      /^Titles never contain repeated spaces\.\n\nCloses #42\n\n## Changes/,
    )
  })

  it('still opens a pull request for a run recorded with a wl/<slug> branch', async () => {
    const { repo, remote, store, gh, io } = await freshBuild()
    const runId = findRun(store, repo, SLUG)?.id ?? ''
    const events = join(store, 'runs', runId, 'events.jsonl')
    const legacy = readFileSync(events, 'utf8')
      .replaceAll(`fix/${SLUG}`, `wl/${SLUG}`)
      .replace(/,"idea":"[^"]*","workType":"fix","issue":null/, '')
    writeFileSync(events, legacy)
    sh(repo, 'git', ['branch', '-m', `wl/${SLUG}`])
    expect(findRun(store, repo, SLUG)).toMatchObject({ workType: 'fix', branch: `wl/${SLUG}` })
    expect(await run(['pr', SLUG], io())).toBe(0)
    expect(sh(remote, 'git', ['rev-parse', `wl/${SLUG}`])).toBe(
      sh(repo, 'git', ['rev-parse', 'HEAD']),
    )
    const create = calls(gh.log).find((args) => args[1] === 'create') ?? []
    expect(create[create.indexOf('--head') + 1]).toBe(`wl/${SLUG}`)
  })

  it('accepts a reworded build commit and records its new SHA', async () => {
    const { repo, store, gh, io } = await freshBuild()
    sh(repo, 'git', ['commit', '-q', '--amend', '-m', 'fix(titles): collapse runs of spaces'])
    const reworded = sh(repo, 'git', ['rev-parse', 'HEAD'])
    expect(await run(['pr', SLUG], io())).toBe(0)
    expect(findRun(store, repo, SLUG)).toMatchObject({ phase: 'in review', commit: reworded })
    const create = calls(gh.log).find((args) => args[1] === 'create') ?? []
    expect(create[create.indexOf('--title') + 1]).toBe('fix(titles): collapse runs of spaces')
  })

  it('refuses a branch whose content changed after the build commit', async () => {
    const { repo, gh, io } = await freshBuild()
    writeFileSync(join(repo, 'extra.txt'), 'x')
    sh(repo, 'git', ['add', 'extra.txt'])
    sh(repo, 'git', ['commit', '-qm', 'chore: something extra'])
    const out = io()
    expect(await run(['pr', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toContain(`fix/${SLUG} no longer holds the build of ${SLUG}`)
    expect(calls(gh.log).some((args) => args[1] === 'create')).toBe(false)
  })

  it('finishes the job when run again after gh failed to open the pull request', async () => {
    const { repo, remote, store, gh, io } = await freshBuild()
    const env = { FAKE_GH_CREATE_FAIL_ONCE: join(gh.bin, 'failed-once') }
    const failed = io(env)
    expect(await run(['pr', SLUG], failed)).toBe(3)
    expect(failed.stderr.join('\n')).toBe(
      `fix/${SLUG} is pushed, but gh could not open the pull request: HTTP 502: Bad Gateway\nNext: wl pr ${SLUG}, once the cause is fixed.`,
    )
    expect(findRun(store, repo, SLUG)?.phase).toBe('committed')
    expect(sh(remote, 'git', ['rev-parse', `fix/${SLUG}`])).toBe(
      sh(repo, 'git', ['rev-parse', 'HEAD']),
    )
    expect(await run(['pr', SLUG], io(env))).toBe(0)
    expect(calls(gh.log).filter((args) => args[1] === 'create')).toHaveLength(2)
    expect(findRun(store, repo, SLUG)).toMatchObject({ phase: 'in review', pr: { number: 7 } })
  })

  it('never force-pushes over a remote branch that has diverged', async () => {
    const { repo, remote, gh, io } = await freshBuild()
    const orphan = sh(repo, 'git', ['commit-tree', 'HEAD^{tree}', '-m', 'someone else'])
    sh(repo, 'git', ['push', '--quiet', 'origin', `${orphan}:refs/heads/fix/${SLUG}`])
    const out = io()
    expect(await run(['pr', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toContain('wl never force-pushes')
    expect(sh(remote, 'git', ['rev-parse', `fix/${SLUG}`])).toBe(orphan)
    expect(calls(gh.log).some((args) => args[1] === 'create')).toBe(false)
  })

  it.each([
    [
      'uncommitted changes',
      async (repo: string) => writeFileSync(join(repo, 'stray.txt'), 'x'),
      {},
      'uncommitted changes',
    ],
    ['a signed-out gh', async () => {}, { FAKE_GH_AUTH: 'fail' }, 'gh is not signed in'],
    [
      'no origin',
      async (repo: string) => sh(repo, 'git', ['remote', 'remove', 'origin']),
      {},
      'no origin remote',
    ],
  ])('refuses %s', async (_name, prepare, env, message) => {
    const { repo, io } = await freshBuild()
    await prepare(repo)
    const out = io(env)
    expect(await run(['pr', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toContain(message)
  })

  it('refuses a build that is not committed yet', async () => {
    const { repo, io } = await freshBuild()
    const out = io()
    await run(['plan', 'start', 'another-idea', 'Another idea'], io())
    expect(await run(['pr', 'another-idea'], out)).toBe(3)
    expect(out.stderr.join('')).toContain('has no committed build')
    expect(repo).toBeTruthy()
  })
})
