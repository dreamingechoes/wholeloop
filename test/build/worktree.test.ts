// A build runs in its own worktree, so the person's checkout keeps its branch and its uncommitted
// changes from the start of the build to its pull request (#157).
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { setupCommand } from '../../src/check/config.js'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/plan/workspace.js'
import { repositoryLines } from '../../src/release/repository.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture, run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const WORKTREE = `.wholeloop/worktrees/${SLUG}`
const COLLAPSE = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
const FIXED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"

/** A repository with an approved spec, an origin, and the person's own work in progress. */
async function prepareApproved(extra: Record<string, string> = {}) {
  const repo = tempRepo({
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node titles.test.js' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    'notes.md': 'notes\n',
    ...extra,
  })
  const remote = join(tempDir('wl-remote-'), 'origin.git')
  mkdirSync(remote)
  sh(remote, 'git', ['init', '--quiet', '--template=', '--bare', '--initial-branch=main'])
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
  return { repo, remote, store, gh, io, worktree, state, untouched }
}

const approved = repeatFixture(prepareApproved, ({ repo, remote, store, gh }) => [
  repo,
  remote,
  store,
  gh.bin,
])

/** The build's change, made where the build runs. */
function implement(dir: string) {
  writeFileSync(join(dir, 'titles.test.js'), titleTests(COLLAPSE))
  writeFileSync(join(dir, 'titles.js'), FIXED)
}

describe('a build in its own worktree', () => {
  it('names the current directory when started again from inside its worktree', async () => {
    const { io, worktree } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    // A headless turn runs in the worktree: a path relative to the repository root sent its
    // client to read the spec in the person's checkout, outside the directory it may read.
    const inside = io({}, worktree)
    expect(await run(['build', 'start', SLUG], inside)).toBe(0)
    const out = inside.stdout.join('\n')
    expect(out).toContain(
      [
        `Resumed ${SLUG} on fix/${SLUG}.`,
        'Building in ./: edit files there; your checkout is not touched.',
      ].join('\n'),
    )
    expect(out).toContain(`Spec: .wholeloop/work/${SLUG}/spec.md`)
    expect(existsSync(join(worktree, '.wholeloop', 'work', SLUG, 'spec.md'))).toBe(true)
  })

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

  it('carries on in its worktree when the spec is approved again before the commit (#174)', async () => {
    const { io, worktree, state, untouched } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    const inside = () => io({}, worktree)
    implement(worktree)
    expect(await run(['check', '--for', SLUG], inside())).toBe(0)
    const spec = specPath(worktree, SLUG)
    const original = readFileSync(spec, 'utf8')
    writeFileSync(spec, original.replace('collapses spaces', 'collapses runs'))
    const approval = inside()
    expect(await run(['plan', 'approve', SLUG], approval)).toBe(0)
    const note = inside()
    expect(
      await run(['build', 'note', SLUG, 'Check the title with three spaces.'], note),
      note.stderr.join('\n'),
    ).toBe(0)
    expect(approval.stdout).toEqual([
      `Approved ${SLUG} again during its build. Next: carry on with the build; wl check --for ${SLUG} checks the new criteria.`,
    ])
    expect(await run(['build', 'finish', SLUG], inside())).toBe(1)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], inside()),
    ).toBe(3)

    const failed = inside()
    expect(await run(['check', '--for', SLUG, '--json'], failed)).toBe(1)
    expect(JSON.parse(failed.stdout.join(''))).toMatchObject({
      attempt: 2,
      criteria: [{ status: 'failed' }],
    })
    writeFileSync(spec, readFileSync(spec, 'utf8').replace("'a  b'", "'a   b'"))
    const json = inside()
    expect(await run(['plan', 'approve', SLUG, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/plan-approve@1',
      changed: true,
      duringBuild: true,
    })
    writeFileSync(
      join(worktree, 'titles.test.js'),
      titleTests(COLLAPSE.replace('collapses spaces', 'collapses runs').replace('a  b', 'a   b')),
    )
    expect(await run(['check', '--for', SLUG], inside())).toBe(0)
    expect(state()).toMatchObject({ phase: 'building', worktree: WORKTREE, attempts: 3, limit: 3 })
    untouched()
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

/** A setup that installs into an ignored folder, and a base test that needs it installed. */
const SETUP = `node -e "require('fs').mkdirSync('deps');require('fs').writeFileSync('deps/marker','')"`
const NEEDS_SETUP = {
  '.gitignore': 'deps/\n.env\n',
  'setup.test.js':
    "require('node:test')('setup ran', () => require('node:assert').ok(require('fs').existsSync('deps/marker')))\n",
}
const config = (settings: Record<string, string>) => ({
  '.wholeloop/config.json': `${JSON.stringify(settings)}\n`,
})

describe('preparing a new worktree (#158)', () => {
  it('installs a manifest-only dependency before checking and reruns setup on resume after a lock edit', async () => {
    const pkg = { name: 'fixture', version: '1.0.0', scripts: { test: 'node --test' } }
    const { io, store, worktree, state } = await prepareApproved({
      'package.json': JSON.stringify(pkg),
      'package-lock.json': JSON.stringify({
        ...pkg,
        lockfileVersion: 3,
        packages: { '': { name: pkg.name, version: pkg.version } },
      }),
      '.gitignore': 'node_modules/\n',
      'vendor/example-dep/package.json': '{"name":"example-dep","version":"1.0.0"}',
      'vendor/example-dep/index.js': 'module.exports = true\n',
    })
    const local = () => io({ npm_config_offline: 'true', npm_config_audit: 'false' })
    expect(await run(['build', 'start', SLUG], local())).toBe(0)
    implement(worktree)
    const manifest = join(worktree, 'package.json')
    const lock = join(worktree, 'package-lock.json')
    const oldLock = readFileSync(lock, 'utf8')
    writeFileSync(
      manifest,
      JSON.stringify({ ...pkg, dependencies: { 'example-dep': 'file:vendor/example-dep' } }),
    )
    writeFileSync(
      join(worktree, 'titles.test.js'),
      titleTests(COLLAPSE) +
        "test('dependency is installed', () => assert.equal(require('example-dep'), true))\n",
    )
    const check = local()
    expect(await run(['check', '--for', SLUG], check), check.stderr.join('\n')).toBe(0)
    expect(check.stderr.join('\n')).toContain('Setup: npm install')
    expect(readFileSync(lock, 'utf8')).not.toBe(oldLock)
    expect(state()?.attempts).toBe(1)
    writeFileSync(lock, `${readFileSync(lock, 'utf8')}\n`)
    const resume = local()
    expect(await run(['build', 'start', SLUG], resume)).toBe(0)
    expect(resume.stdout.join('\n')).toContain('Setup: npm ci')
    expect(state()?.attempts).toBe(1)
    expect(await run(['build', 'start', SLUG], local())).toBe(0)
    expect(
      readRun(store, state()?.id ?? '').filter(({ type }) => type === 'build.setup'),
    ).toHaveLength(3)
  })

  it('writes and copies checks in the worktree without replacing existing commands', async () => {
    const { io, repo, worktree } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    implement(worktree)
    expect(await run(['config', 'add-check', 'test', 'exit 1'], io())).toBe(0)
    expect(await run(['config', 'add-check', 'lint', 'true'], io())).toBe(0)
    expect(await run(['config', 'add-check', 'test', 'npm test'], io({}, worktree))).toBe(0)
    const first = io()
    expect(await run(['check', '--for', SLUG], first)).toBe(0)
    expect(first.stderr.join('\n')).toContain(
      `missing configured checks from the main checkout: lint. Run wl config copy-checks --for ${SLUG}.`,
    )
    expect(await run(['config', 'copy-checks', '--for', SLUG], io())).toBe(0)
    const local = io({}, worktree)
    expect(await run(['config', 'show', '--json'], local)).toBe(0)
    expect(JSON.parse(local.stdout.join('')).checks).toEqual([
      { name: 'test', command: 'npm test' },
      { name: 'lint', command: 'true' },
    ])
    expect(readFileSync(join(repo, '.wholeloop', 'config.json'), 'utf8')).toContain('exit 1')
    const check = io({}, worktree)
    expect(await run(['check', '--list'], check)).toBe(0)
    expect(check.stdout.join('\n')).toContain('lint: true')
    expect(check.stderr).toEqual([])
  })

  it('runs the declared setup before the base check, and links the listed ignored files', async () => {
    const { repo, io, worktree } = await prepareApproved({
      ...NEEDS_SETUP,
      ...config({ setup: SETUP, 'worktree-links': '.env notes.md missing.env' }),
    })
    writeFileSync(join(repo, '.env'), 'TOKEN=local\n')
    const start = io()
    expect(await run(['build', 'start', SLUG], start)).toBe(0)
    const text = start.stdout.join('\n')
    expect(text).toMatch(
      new RegExp(`Setup: ${SETUP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(declared, \\d+s\\)`),
    )
    expect(text).toContain('Linked: .env')
    expect(text).toContain(
      'Not linked: notes.md (git does not ignore it), missing.env (not in your checkout)',
    )
    // The base check needed the setup, so it ran first.
    expect(text).toContain('Base: all checks pass.')
    expect(lstatSync(join(worktree, '.env')).isSymbolicLink()).toBe(true)
    expect(readFileSync(join(worktree, '.env'), 'utf8')).toBe('TOKEN=local\n')
    expect(sh(worktree, 'git', ['status', '--porcelain'])).toBe('')
  })

  it('refuses the build when the setup fails, leaving no worktree or branch', async () => {
    const setup = 'node -e \'console.error("registry unavailable"); process.exit(4)\''
    const { repo, io, worktree, state } = await prepareApproved(config({ setup }))
    const start = io()
    expect(await run(['build', 'start', SLUG], start)).toBe(3)
    expect(start.stderr.join('')).toContain(
      `Setup failed in the build's worktree: ${setup} exited with 4.\nregistry unavailable`,
    )
    expect(start.stderr.join('')).toContain('wl config set setup "<command>"')
    expect(existsSync(worktree)).toBe(false)
    expect(sh(repo, 'git', ['branch', '--list', `fix/${SLUG}`])).toBe('')
    expect(state()?.preparing).toBeUndefined()
  })

  it.each(['clean', 'edited', 'committed', 'foreign'])(
    'checks ownership of a %s interrupted setup',
    async (kind) => {
      const { repo, store, io, state, worktree, untouched } = await approved()
      const branch = `fix/${SLUG}`
      const base = sh(repo, 'git', ['rev-parse', 'main'])
      if (kind !== 'foreign')
        appendEvent(store, state()?.id ?? '', repo, {
          type: 'build.preparing',
          branch,
          base,
          worktree: WORKTREE,
        })
      sh(repo, 'git', ['worktree', 'add', '--quiet', '-b', branch, WORKTREE, base])
      writeFileSync(join(worktree, '..', '.gitignore'), '*\n')
      writeFileSync(
        join(worktree, 'notes.md'),
        kind === 'clean' || kind === 'foreign' ? 'notes\n' : 'keep me\n',
      )
      if (kind === 'committed') {
        sh(worktree, 'git', ['add', 'notes.md'])
        sh(worktree, 'git', ['commit', '--quiet', '-m', 'keep the edit'])
      }
      const start = () => run(['build', 'start', SLUG], io())
      const first = io()
      expect(await run(['build', 'start', SLUG], first)).toBe(kind === 'clean' ? 0 : 3)
      if (kind === 'clean') {
        expect(first.stdout.join('\n')).toContain(
          'Removed the worktree and branch of an interrupted start.',
        )
        expect(state()?.phase).toBe('building')
      } else if (kind === 'foreign') {
        expect(first.stderr.join('\n')).toContain('this build did not create it.')
      } else {
        expect(first.stderr.join('\n')).toContain(`wl clean ${SLUG} --discard`)
        expect(readFileSync(join(worktree, 'notes.md'), 'utf8')).toBe('keep me\n')
        expect(await run(['clean', SLUG, '--discard'], io())).toBe(0)
        expect(existsSync(worktree)).toBe(false)
        expect(await start()).toBe(0)
      }
      untouched()
    },
  )

  it.each([
    ['package-lock.json', 'npm ci'],
    ['pnpm-lock.yaml', 'pnpm install --frozen-lockfile'],
    ['yarn.lock', 'yarn install --immutable'],
    ['Gemfile.lock', 'bundle install'],
    ['mix.lock', 'mix deps.get'],
  ])('detects the setup from %s', (lockfile, command) => {
    expect(setupCommand(null, (file) => file === lockfile)).toEqual({ command, source: lockfile })
  })

  it('runs no setup without a lockfile or with none', () => {
    expect(setupCommand(null, () => false)).toBeNull()
    expect(setupCommand({ setup: 'none' }, () => true)).toBeNull()
    expect(setupCommand({ setup: 'make deps' }, () => true)).toEqual({
      command: 'make deps',
      source: 'declared',
    })
  })
})

const OTHER = 'slug-titles-for-links'
const OTHER_SPEC = `---
slug: ${OTHER}
status: draft
---
# Slug titles for links

## Goal
A title can be turned into a link slug.

## Context
Links are typed by hand today.

## Acceptance criteria
- [ ] 'A b' becomes 'a-b' — checked by test "slugs titles"

## Out of scope
- Accents.

## Checks
npm test

## Open questions
`

describe('two builds at once (#159)', () => {
  it('each commit only what it checked, in the same repository and store', async () => {
    const { repo, store, io, worktree } = await prepareApproved({
      'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
    })
    expect(await run(['plan', 'start', OTHER, '--type', 'feat', 'Slug titles'], io())).toBe(0)
    writeFileSync(specPath(repo, OTHER), OTHER_SPEC)
    expect(await run(['plan', 'approve', OTHER], io())).toBe(0)
    const other = join(repo, `.wholeloop/worktrees/${OTHER}`)
    // Started, checked and committed side by side, as two sessions would.
    const both = (args: (slug: string) => string[]) =>
      Promise.all([run(args(SLUG), io()), run(args(OTHER), io())])
    expect(await both((slug) => ['build', 'start', slug])).toEqual([0, 0])
    implement(worktree)
    writeFileSync(
      join(other, 'slug.js'),
      "module.exports = (value) => value.trim().toLowerCase().replace(/ +/g, '-')\n",
    )
    writeFileSync(
      join(other, 'slug.test.js'),
      "require('node:test')('slugs titles', () => require('node:assert').equal(require('./slug.js')('A b'), 'a-b'))\n",
    )
    expect(await both((slug) => ['check', '--for', slug])).toEqual([0, 0])
    expect(
      await both((slug) => [
        'build',
        'commit',
        slug,
        '--message',
        slug === SLUG ? 'fix(titles): collapse repeated spaces' : 'feat(titles): slug titles',
      ]),
    ).toEqual([0, 0])
    const files = (dir: string) =>
      sh(dir, 'git', ['show', '--name-only', '--format=', 'HEAD']).split('\n').sort()
    expect(files(worktree)).toEqual(['titles.js', 'titles.test.js'])
    expect(files(other)).toEqual(['slug.js', 'slug.test.js'])
    for (const [slug, dir] of [
      [SLUG, worktree],
      [OTHER, other],
    ] as const)
      expect(findRun(store, repo, slug)).toMatchObject({
        phase: 'committed',
        commit: sh(dir, 'git', ['rev-parse', 'HEAD']),
        attempts: 1,
      })
  })
})

describe('the release of a build in a worktree', () => {
  it('offers one command for the worktree and branch', () => {
    expect(
      repositoryLines(
        {
          slug: SLUG,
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
    ).toEqual(['To clean up the local build:', `  wl clean ${SLUG}`])
  })
})
