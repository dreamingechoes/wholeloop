import { execFileSync } from 'node:child_process'
// A real local Git transport and a fixture glab exercise the complete host boundary.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { configureFactory } from '../../measure/smoke/factory.js'
import { run } from '../../src/cli/run.js'
import { hostChoice, hostFor } from '../../src/hosts/index.js'
import { findRun } from '../../src/state/runs.js'
import { readRunFile } from '../../src/state/store.js'
import { fixture as factoryFixture } from '../factory/fixture.js'
import { committedBuild, fakeGh, SLUG } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { run as git, tempDir, tempRepo } from '../helpers/temp.js'

const origin = 'https://gitlab.invalid/group/subgroup/fixture.git'
const url = 'https://gitlab.invalid/group/subgroup/fixture/-/merge_requests/7'
const endpoint = 'projects/group%2Fsubgroup%2Ffixture/'

function fixture() {
  const bin = tempDir()
  const log = join(bin, 'glab.log')
  const record = join(bin, 'mr.json')
  writeExecutable(join(bin, 'glab'), readFileSync('test/fixtures/glab.mjs', 'utf8'))
  const env = { GLAB_LOG: log, GLAB_RECORD: record }
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map(
            (line) => JSON.parse(line) as { args: string[]; body: Record<string, string> | null },
          )
      : []
  return { origin, bin, env, calls, record }
}

it('plans, drafts from a template, edits, marks ready, rehearses, releases and learns on GitLab', async () => {
  const f = fixture()
  const build = await committedBuild({
    host: f,
    issue: 42,
    files: { '.gitlab/merge_request_templates/Change.md': '## Summary\n\n## Verification\n' },
  })
  const invoke = async (...args: string[]) => {
    const io = build.io()
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const state = () => findRun(build.store, build.repo, SLUG)
  expect(state()?.issue).toBe(42)
  expect(readRunFile(build.store, state()?.id ?? '', 'issue.md')).toContain('Keep words readable.')
  expect((await invoke('next')).out).toContain('needs its merge request.')
  expect((await invoke('status')).out).toContain('ready for a merge request:')
  const opened = await invoke('pr', SLUG)
  expect(opened.code, opened.err).toBe(0)
  expect(opened.out.split('\n')[0]).toBe(`Opened a draft merge request: ${url}`)
  const created = f.calls().find(({ args }) => args[1] === `${endpoint}merge_requests`)
  expect(created?.body).toMatchObject({
    title: 'Draft: fix(titles): collapse repeated spaces',
    target_branch: 'main',
  })
  expect(created?.body?.description).toContain('## Summary')
  expect(created?.body?.description).toContain('## Verification')
  expect(created?.body?.description).toContain('## wholeloop')
  const edited = await invoke('pr', SLUG, '--update', '--json')
  expect(edited.code, edited.err).toBe(0)
  expect(JSON.parse(edited.out)).toMatchObject({
    schema: 'wholeloop/pr@1',
    host: 'gitlab',
    url,
    number: 7,
    draft: true,
    existing: true,
    updated: true,
  })
  expect(
    f.calls().find(({ body }) => body && 'description' in body && !('title' in body)),
  ).toBeDefined()
  const ready = await invoke('pr', SLUG, '--ready')
  expect(ready.code, ready.err).toBe(0)
  expect(ready.out.split('\n')[0]).toBe(`Marked the merge request ready for review: ${url}`)
  expect(JSON.parse(readFileSync(f.record, 'utf8')).draft).toBe(false)
  const rehearsal = await invoke('learn', SLUG, '--rehearse')
  expect(rehearsal.code).toBe(3)
  expect(rehearsal.err).toContain('No production site origin is set.')
  expect(f.calls().find(({ args }) => args[1]?.endsWith('/notes'))?.body?.body).toContain(
    'Success checks not rehearsed',
  )
  const status = await invoke('pr', SLUG, '--status')
  expect(status.code, status.err).toBe(0)
  expect(status.out).toMatch(/: OPEN, CI none\.$/)
  const head = git(build.repo, 'git', ['rev-parse', 'HEAD'])
  git(build.repo, 'git', ['push', 'origin', 'HEAD:main'])
  writeFileSync(
    f.record,
    JSON.stringify({
      ...JSON.parse(readFileSync(f.record, 'utf8')),
      state: 'merged',
      merged_at: '2026-12-01T10:00:00Z',
      merge_commit_sha: head,
    }),
  )
  const released = await invoke('release', SLUG, '--json')
  expect(released.code, released.err).toBe(0)
  expect(JSON.parse(released.out)).toMatchObject({
    schema: 'wholeloop/release@1',
    host: 'gitlab',
    url,
    merge: { commit: head },
    deployment: { state: 'completed' },
  })
  expect(state()?.merge?.commit).toBe(head)
  expect(JSON.parse(released.out).notes).toContain('Merged merge request as')
  const learned = await invoke('learn', SLUG, '--json')
  expect(learned.code, learned.err).toBe(0)
  expect(JSON.parse(learned.out)).toMatchObject({
    schema: 'wholeloop/learn@1',
    host: 'gitlab',
    slug: SLUG,
  })
  expect(
    f.calls().filter(({ args }) => args[1] === `${endpoint}pipelines?sha=${head}`),
  ).toHaveLength(2)
  expect(f.calls().some(({ args }) => args[1] === `${endpoint}merge_requests/7`)).toBe(true)
  expect(existsSync(build.gh.log)).toBe(false)
})

it('reads the pipeline and the notes of a merge request, and who can write', async () => {
  const f = fixture()
  const answers = join(f.bin, 'answers.json')
  const build = await committedBuild({ host: { ...f, env: { ...f.env, GLAB_OBSERVED: answers } } })
  expect(await run(['pr', SLUG], build.io())).toBe(0)
  const head = git(build.repo, 'git', ['rev-parse', 'HEAD'])
  const note = (id: number, username: string, rest: object = {}) => ({
    id,
    type: 'DiffNote',
    body: 'Name this constant.',
    system: false,
    resolved: false,
    author: { username },
    created_at: new Date(Date.now() + 60_000).toISOString(),
    position: { new_path: 'titles.js', new_line: 1 },
    ...rest,
  })
  const job = (name: string, status: string, rest: object = {}) => ({
    id: name.length,
    name,
    stage: 'test',
    status,
    web_url: `https://gitlab.invalid/group/subgroup/fixture/-/jobs/${name.length}`,
    ...rest,
  })
  const read = async (answer: object) => {
    writeFileSync(answers, JSON.stringify(answer))
    const io = build.io()
    expect(await run(['pr', SLUG, '--status', '--json'], io), io.stderr.join('\n')).toBe(0)
    return JSON.parse(io.stdout.join('')).observation
  }
  const members = [
    { username: 'reviewer', access_level: 30, state: 'active' },
    { username: 'visitor', access_level: 20, state: 'active' },
    { username: 'visitor-lead', access_level: 40, state: 'active' },
  ]
  const seen = await read({
    pipeline: { id: 19, sha: head },
    jobs: [
      job('linux', 'failed'),
      job('lint', 'success'),
      job('preview', 'failed', { allow_failure: true }),
      job('deploy', 'manual', { allow_failure: true }),
    ],
    trace: 'Error: expected 2 titles, got 3',
    notes: [
      note(1, 'reviewer'),
      note(2, 'visitor'),
      note(3, 'reviewer', { resolved: true }),
      note(4, 'reviewer', { system: true }),
      note(5, 'reviewer', { type: null, position: undefined, body: 'Please rename it.' }),
    ],
    members,
  })
  expect(seen).toMatchObject({ url, head, state: 'OPEN', ci: 'failed' })
  expect(seen.checks).toEqual([
    expect.objectContaining({
      name: 'linux',
      workflow: 'test',
      bucket: 'fail',
      required: true,
      output: 'Error: expected 2 titles, got 3',
    }),
    expect.objectContaining({ name: 'lint', bucket: 'pass', required: true }),
    expect.objectContaining({ name: 'preview', bucket: 'fail', required: false }),
    expect.objectContaining({ name: 'deploy', bucket: 'skipping', required: false }),
  ])
  expect(seen.comments).toEqual([
    expect.objectContaining({
      id: 'inline:1',
      author: 'reviewer',
      path: 'titles.js',
      line: 1,
      requested: true,
      writes: true,
    }),
    // Another member has a name that starts the same.
    expect.objectContaining({ id: 'inline:2', author: 'visitor', writes: false }),
    expect.objectContaining({ id: 'comment:5', kind: 'comment', writes: true }),
  ])
  expect(seen.comments[2].path).toBeUndefined()
  // A pipeline of an earlier commit says nothing of this one. One that ran the merged result does.
  const jobs = [job('linux', 'running')]
  const pipeline = { id: 19, sha: 'c'.repeat(40) }
  expect(await read({ pipeline, jobs })).toMatchObject({ ci: 'none', checks: [] })
  expect(await read({ pipeline, jobs, parents: ['d'.repeat(40), head] })).toMatchObject({
    ci: 'pending',
  })
})

it('reviews a hosted merge request, and prints the cleanup of its draft', async () => {
  const f = fixture()
  const build = await committedBuild({ host: f })
  expect(await run(['pr', SLUG], build.io())).toBe(0)
  const base_sha = git(build.repo, 'git', ['rev-parse', 'main'])
  writeFileSync(
    f.record,
    JSON.stringify({ ...JSON.parse(readFileSync(f.record, 'utf8')), diff_refs: { base_sha } }),
  )
  const review = build.io()
  expect(await run(['review', 'start', url], review), review.stderr.join('\n')).toBe(0)
  expect(review.stdout.join('\n')).toContain(url)
  const other = build.io()
  expect(await run(['review', 'start', url.replace('/fixture/', '/other/')], other)).toBe(3)
  const dropped = build.io()
  expect(await run(['drop', SLUG, 'No longer needed.', '--json'], dropped)).toBe(0)
  expect(JSON.parse(dropped.stdout.join(''))).toMatchObject({
    schema: 'wholeloop/drop@1',
    host: 'gitlab',
    cleanup: { closeDraft: 'glab mr close 7 --repo https://gitlab.invalid/group/subgroup/fixture' },
  })
  expect(JSON.parse(readFileSync(f.record, 'utf8')).state).toBe('opened')
  const [binary, ...args] = JSON.parse(dropped.stdout.join('')).cleanup.closeDraft.split(' ')
  execFileSync(binary, args, { cwd: build.repo, env: dropped.env })
  expect(JSON.parse(readFileSync(f.record, 'utf8')).state).toBe('closed')
})

it.each([
  ['https://github.com/group/project.git', undefined, 'github', 'origin', true],
  ['git@gitlab.example.com:group/sub/project.git', undefined, 'gitlab', 'origin', true],
  [origin, undefined, 'gitlab', 'origin', false],
  ['https://code.example.com/group/project.git', 'gitlab', 'gitlab', 'setting', true],
  [origin, 'github', 'github', 'setting', true],
  ['https://code.example.com/group/project.git', undefined, 'github', 'default', false],
  ['', undefined, 'github', 'default', true],
] as const)(
  'reports host and sign-in for %s / %s',
  async (remote, setting, id, source, signedIn) => {
    const repo = tempRepo()
    const f = fixture()
    const gh = fakeGh()
    if (remote) git(repo, 'git', ['remote', 'add', 'origin', remote])
    const io = () =>
      memoryIo(repo, {
        WHOLELOOP_HOME: tempDir(),
        PATH: `${gh.bin}${delimiter}${f.bin}${delimiter}${process.env.PATH}`,
        ...f.env,
        FAKE_GH_AUTH: signedIn ? undefined : 'fail',
        GLAB_AUTH: signedIn ? undefined : 'fail',
      })
    if (setting) expect(await run(['config', 'set', 'host', setting], io())).toBe(0)
    expect(hostChoice(repo)).toMatchObject({ id, source })
    const doctor = io()
    await run(['doctor', '--json'], doctor)
    expect(JSON.parse(doctor.stdout.join(''))).toMatchObject({
      host: id,
      hostSource: source,
      hostSignedIn: signedIn,
    })
    const human = io()
    await run(['doctor', '--all'], human)
    expect(human.stdout.join('\n').split('\n')).toContain(
      `Code host: ${id} (${source}), CLI ${signedIn ? 'signed in' : 'not signed in'}.`,
    )
    if (id === 'gitlab') expect(f.calls().every(({ args }) => args[0] === 'auth')).toBe(true)
  },
)

it('refuses GitLab factory integration before reading its queue', async () => {
  const f = factoryFixture()
  await configureFactory(f)
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'integrated',
    '--integration',
    'review/queue',
    '--points',
    'spec,ready,integrate',
    '--runs',
    '3',
  )
  const local = f.git('remote', 'get-url', 'origin')
  f.git('config', `url.${local}.insteadOf`, origin)
  f.git('remote', 'set-url', 'origin', origin)
  expect(f.git('remote', 'get-url', 'origin')).toBe(local)
  const io = memoryIo(f.project, f.env)
  expect(await run(['factory', '--client', 'opencode'], io)).toBe(3)
  expect(io.stderr.join('\n').split('\n')[0]).toBe('Factory integration needs GitHub for now.')
  expect(existsSync(`${f.env.WL_SMOKE_PR}.items`)).toBe(false)
})

it('keeps literal host CLI launches inside the host directory', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.startsWith('hosts/'),
  )
  const launches = files.filter((file) =>
    /['"`](?:gh|glab)['"`]|\b(?:execFile(?:Sync)?|spawn(?:Sync)?|exec(?:Sync)?|runCommand)\s*\(\s*['"`](?:gh|glab)(?:['"`]|\s)/.test(
      readFileSync(join('src', file), 'utf8'),
    ),
  )
  expect(launches).toEqual([])
})

it.each([
  ['running', undefined, 'pending'],
  ['manual', undefined, 'pending'],
  ['failed', undefined, 'failed'],
  ['success', undefined, 'completed'],
  ['absent', undefined, 'absent'],
  ['success', 'other-commit', 'unknown'],
] as const)('maps pipeline status %s on the recorded commit', (pipeline, sha, expected) => {
  const f = fixture()
  const repo = tempRepo()
  git(repo, 'git', ['remote', 'add', 'origin', origin])
  const host = hostFor(repo, {
    ...f.env,
    PATH: `${f.bin}${delimiter}${process.env.PATH}`,
    GLAB_PIPELINE: pipeline,
    GLAB_SHA: sha,
  })
  expect(host.commitChecks('commit', url, Infinity)).toMatchObject({
    commit: 'commit',
    state: expected,
  })
})

it('pins a fast-forward only when the fetched target equals the merged head', async () => {
  const f = fixture()
  const build = await committedBuild({ host: f })
  expect(await run(['pr', SLUG], build.io())).toBe(0)
  const head = git(build.repo, 'git', ['rev-parse', 'HEAD'])
  writeFileSync(
    f.record,
    JSON.stringify({
      ...JSON.parse(readFileSync(f.record, 'utf8')),
      state: 'merged',
      merged_at: '2026-12-01T10:00:00Z',
      merge_commit_sha: null,
    }),
  )
  const unknown = build.io()
  expect(await run(['release', SLUG], unknown)).toBe(3)
  expect(unknown.stderr.join('')).toContain('did not report a verifiable merge commit and time')
  expect(findRun(build.store, build.repo, SLUG)?.merge).toBeNull()
  git(build.repo, 'git', ['push', 'origin', 'HEAD:main'])
  const released = build.io()
  expect(await run(['release', SLUG, '--json'], released)).toBe(0)
  expect(JSON.parse(released.stdout.join(''))).toMatchObject({ merge: { commit: head } })
})
