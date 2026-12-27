// A repository with a committed wholeloop build, for tests of what comes after the build.
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, delimiter, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import {
  appendEvent,
  listRunIds,
  readRepos,
  readRun,
  registerRepo,
  setEventSession,
} from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { isolatedClientEnv, memoryIo } from './io.js'
import { publishSeed, repeatFixture, run as sh, tempDir, tempRepo, WITHOUT_TRIAL } from './temp.js'

export const SLUG = 'collapse-spaces-in-titles'
export const SPEC = `---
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

const COLLAPSE_TEST = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"

/** The fixture's tests: the base passes them, and a build adds the spec's case. */
export function titleTests(...cases: string[]): string {
  return [
    "const { test } = require('node:test')",
    "const assert = require('node:assert/strict')",
    "const title = require('./titles.js')",
    "test('trims titles', () => assert.equal(title(' a '), 'a'))",
    ...cases,
    '',
  ].join('\n')
}

/** A fake gh that records its arguments and the body it was given, driven by environment variables. */
export function fakeGh(): { bin: string; log: string } {
  const bin = tempDir('wl-bin-')
  const log = join(bin, 'gh.log')
  writeExecutable(
    join(bin, 'gh-slow'),
    `#!/usr/bin/env node
const fs = require('node:fs')
const file = (name) => require('node:path').join(require('node:path').dirname(process.argv[1]), name)
const git = (...args) => require('node:child_process').execFileSync('git', args, {encoding:'utf8'}).trim()
const prFile = file('pr-record.json')
const args = process.argv.slice(2)
fs.appendFileSync(file('gh.log'), JSON.stringify(args) + '\\n')
if (args[0] === 'auth') process.exit(process.env.FAKE_GH_AUTH === 'fail' ? 1 : 0)
if (args[0] === 'api' && (args[1].includes('/pulls/') || args[1].includes('/issues/')) && (args[1].endsWith('/comments') || args[1].endsWith('/reviews'))) { console.log('[[]]'); process.exit(0) }
if (args[0] === 'api' && args[1].endsWith('/permission')) { console.log('{"permission":"read"}'); process.exit(0) }
if (args[0] === 'pr' && args[1] === 'checks') { console.log('[]'); process.exit(0) }
if (args[0] === 'api' && args[1].includes('/deployments')) {
  const file = process.env.FAKE_GH_PREVIEW
  const preview = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const id = args[1].endsWith('/statuses') ? args[1].split('/').at(-2) : undefined
  console.log(JSON.stringify([id ? preview.statuses?.[id] || [] : preview.deployments || []]))
  process.exit(0)
}
if (args[0] === 'api' && args[1].includes('/commits/')) {
  const file = process.env.FAKE_GH_DEPLOYMENT
  const deployment = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const key = args[1].endsWith('/check-runs') ? 'check_runs' : 'statuses'
  console.log(JSON.stringify([{ [key]: deployment[key] || [] }]))
  process.exit(0)
}
if (args[0] === 'api' && args[1].includes('/actions/runs?')) {
  console.log(JSON.stringify([{ workflow_runs: [] }]))
  process.exit(0)
}
if (args[0] === 'pr' && args[1] === 'list') { console.log(process.env.FAKE_GH_EXISTING || '[]'); process.exit(0) }
if (args[0] === 'pr' && args[1] === 'create') {
  const failOnce = process.env.FAKE_GH_CREATE_FAIL_ONCE
  if (failOnce && !fs.existsSync(failOnce)) {
    fs.writeFileSync(failOnce, '')
    console.error('HTTP 502: Bad Gateway')
    process.exit(1)
  }
  const body = args[args.indexOf('--body-file') + 1]
  fs.copyFileSync(body, file('body.md'))
  const head = args[args.indexOf('--head') + 1]
  const base = args[args.indexOf('--base') + 1]
  fs.writeFileSync(prFile, JSON.stringify({ number: 7, state: 'OPEN', title: 'Fixture pull request', url: 'https://github.com/example/fixture/pull/7', headRefName: head, headRefOid: git('rev-parse', head), baseRefName: base, baseRefOid: git('rev-parse', base), body: fs.readFileSync(body, 'utf8'), mergedAt: null, mergeCommit: null, reviews: [], comments: [] }))
  console.log('https://github.com/example/fixture/pull/7')
  process.exit(0)
}
if (args[0] === 'issue' && args[1] === 'view') {
  if (process.env.FAKE_GH_ISSUE === 'fail') { console.error('GraphQL: Could not resolve to an issue with the number of ' + args[2] + '.'); process.exit(1) }
  console.log(process.env.FAKE_GH_ISSUE || JSON.stringify({ number: Number(args[2]), title: 'Fixture issue', body: '', labels: [] }))
  process.exit(0)
}
if (args[0] === 'pr' && args[1] === 'view') {
  console.log(process.env.FAKE_GH_VIEW || (fs.existsSync(prFile) ? fs.readFileSync(prFile, 'utf8') : JSON.stringify({ state: 'OPEN', title: 'x', url: 'https://github.com/example/fixture/pull/7', mergedAt: null, mergeCommit: null })))
  process.exit(0)
}
if (args[0] === 'pr' && args[1] === 'edit') {
  if (process.env.FAKE_GH_EDIT === 'fail') { console.error('HTTP 502: Bad Gateway'); process.exit(1) }
  const body = args[args.indexOf('--body-file') + 1]
  fs.copyFileSync(body, file('edited.md'))
  if (fs.existsSync(prFile)) { const record = JSON.parse(fs.readFileSync(prFile, 'utf8')); fs.writeFileSync(prFile, JSON.stringify({...record, headRefOid: git('rev-parse', record.headRefName), body: fs.readFileSync(body, 'utf8')})) }
  process.exit(0)
}
if (args[0] === 'pr' && args[1] === 'ready') process.exit(process.env.FAKE_GH_READY === 'fail' ? 1 : 0)
if (args[0] === 'pr' && args[1] === 'close') process.exit(0)
if (args[0] === 'pr' && args[1] === 'comment') process.exit(process.env.FAKE_GH_COMMENT === 'fail' ? 1 : 0)
process.exit(2)
`,
  )
  writeExecutable(join(bin, 'gh'), readFileSync('test/fixtures/gh-fast.sh', 'utf8'))
  return { bin, log }
}

function buildIo(repo: string, store: string, gh: ReturnType<typeof fakeGh>) {
  const env = isolatedClientEnv()
  env.WHOLELOOP_HOME = store
  env.PATH = `${gh.bin}${delimiter}${env.PATH}`
  return (extra: NodeJS.ProcessEnv = {}) => memoryIo(repo, { ...env, ...extra })
}

// The committed fixture has no worktree or user-specific bindings. Copy its actual Git
// objects and approved evidence into independent directories; relocate the repository through the
// store API so each case keeps its own index, local origin, event log and host fixture.
function cloneCommittedBuild(seed: string) {
  const repo = tempDir('wl-repo-')
  const remote = join(tempDir('wl-remote-'), 'origin.git')
  const store = tempDir()
  const gh = fakeGh()
  const copy = (from: string, to: string) =>
    cpSync(from, to, { recursive: true, verbatimSymlinks: true })
  copy(join(seed, 'repo'), repo)
  copy(join(seed, 'origin'), remote)
  sh(repo, 'git', ['remote', 'set-url', 'origin', remote])
  const source = join(seed, 'store')
  const previous = readRepos(source)[0]
  registerRepo(store, repo, remote, previous ? new Date(previous.lastUsed) : undefined)
  const runFiles = join(source, 'runs')
  cpSync(runFiles, join(store, 'runs'), {
    recursive: true,
    verbatimSymlinks: true,
    filter: (path) => basename(path) !== 'events.jsonl',
  })
  setEventSession(null)
  for (const id of listRunIds(source)) {
    for (const { schema: _schema, at, run: _run, repo: _repo, ...event } of readRun(source, id)) {
      appendEvent(store, id, repo, event, new Date(at))
    }
  }
  if (existsSync(join(seed, 'gh.log'))) copyFileSync(join(seed, 'gh.log'), gh.log)
  return { repo, remote, store, gh, io: buildIo(repo, store, gh) }
}

export async function committedBuild(
  options: {
    issue?: number
    why?: string
    spec?: string
    site?: string
    bindings?: Record<string, unknown>
    files?: Record<string, string>
    /** Also run the new test without the change, as a build does unless its settings say otherwise. */
    trial?: true
    host?: { origin: string; bin: string; env: NodeJS.ProcessEnv }
  } = {},
) {
  const shared = process.env.WHOLELOOP_TEST_REPO_SEEDS
  // A host brings a program and folders of its own. Any other build is the same for the same options.
  const { host, ...described } = options
  const key = JSON.stringify({ ...described, spec: options.spec ?? SPEC })
  const seed =
    shared && !host
      ? join(shared, `committed-build-${createHash('sha256').update(key).digest('hex')}`)
      : undefined
  if (seed && existsSync(seed)) return cloneCommittedBuild(seed)
  // These cases begin after a real check. The package-manager detection tests have their own
  // fixtures, so this one declares the single test file and runs it directly.
  const config = {
    worktrees: 'off',
    ...(options.trial ? {} : WITHOUT_TRIAL),
    checks: [{ name: 'test', command: 'node titles.test.js' }],
    site: options.site,
    bindings: options.bindings,
  }
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify(config),
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node titles.test.js' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    ...options.files,
  })
  const remote = join(tempDir('wl-remote-'), 'origin.git')
  mkdirSync(remote)
  sh(remote, 'git', ['init', '--quiet', '--template=', '--bare', '--initial-branch=main'])
  sh(repo, 'git', ['remote', 'add', 'origin', options.host?.origin ?? remote])
  if (options.host) {
    // All actual Git transport stays in the temp directory.
    sh(repo, 'git', ['config', `url.${remote}.insteadOf`, options.host.origin])
    if (sh(repo, 'git', ['remote', 'get-url', 'origin']) !== remote)
      throw new Error('The fixture origin did not resolve to the local repository.')
  }
  const store = tempDir()
  const gh = fakeGh()
  const standardIo = buildIo(repo, store, gh)
  const io = (extra: NodeJS.ProcessEnv = {}) => {
    const input = standardIo(extra)
    if (options.host) {
      Object.assign(input.env, options.host.env)
      input.env.PATH = `${options.host.bin}${delimiter}${input.env.PATH}`
    }
    return input
  }
  const issue = options.issue ? ['--issue', String(options.issue)] : []
  await run(['plan', 'start', SLUG, '--type', 'fix', ...issue, 'Collapse spaces in titles'], io())
  writeFileSync(specPath(repo, SLUG), options.spec ?? SPEC)
  await run(['plan', 'approve', SLUG], io())
  await run(['build', 'start', SLUG], io())
  writeFileSync(join(repo, 'titles.test.js'), titleTests(COLLAPSE_TEST))
  writeFileSync(
    join(repo, 'titles.js'),
    "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
  )
  await run(['check', '--for', SLUG], io())
  const committed = await run(
    [
      'build',
      'commit',
      SLUG,
      '--message',
      'fix(titles): collapse repeated spaces',
      ...(options.why ? ['--why', options.why] : []),
    ],
    io(),
  )
  if (committed !== 0) throw new Error('fixture build did not commit')
  if (seed)
    publishSeed(seed, (candidate) => {
      const copy = (from: string, name: string) =>
        cpSync(from, join(candidate, name), { recursive: true, verbatimSymlinks: true })
      copy(repo, 'repo')
      copy(remote, 'origin')
      copy(store, 'store')
      if (existsSync(gh.log)) copyFileSync(gh.log, join(candidate, 'gh.log'))
    })
  return { repo, remote, store, gh, io }
}

/** Keep a real committed build and restore its checkout, origin, records and log per case. */
export const repeatCommittedBuild = (options?: Parameters<typeof committedBuild>[0]) =>
  repeatFixture(
    () => committedBuild(options),
    ({ repo, remote, store, gh }) => [repo, remote, store, gh.bin],
  )
