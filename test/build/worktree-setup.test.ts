// A build runs in its own worktree, so the person's checkout keeps its branch and its uncommitted
// changes from the start of the build to its pull request (#157).
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { setupCommand } from '../../src/check/chosen.js'
import { run } from '../../src/cli/run.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { SLUG, titleTests } from '../helpers/flow.js'
import { run as sh, tempDir } from '../helpers/temp.js'

import { approved, COLLAPSE, implement, prepareApproved, WORKTREE } from './worktree-fixture.js'

const SETUP = `node -e "require('fs').mkdirSync('deps');require('fs').writeFileSync('deps/marker','')"`
const NEEDS_SETUP = {
  '.gitignore': 'deps/\n.env\n',
  'setup.test.js':
    "require('node:test')('setup ran', () => require('node:assert').ok(require('fs').existsSync('deps/marker')))\n",
}
// These cases are about the setup, so their check runs without npm in between.
const config = (settings: Record<string, string>) => ({
  '.wholeloop/config.json': `${JSON.stringify({ checks: [{ name: 'test', command: 'node --test' }], ...settings })}\n`,
})

describe('preparing a new worktree (#158)', () => {
  it('installs a manifest-only dependency before checking and reruns setup on resume after a lock edit', async () => {
    const pkg = { name: 'fixture', version: '1.0.0', scripts: { test: 'node --test' } }
    const { io, store, worktree, state } = await prepareApproved({
      ...config({}),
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
    ['package-lock.json', 'package.json', 'npm ci'],
    ['pnpm-lock.yaml', 'package.json', 'pnpm install --frozen-lockfile'],
    ['yarn.lock', 'package.json', 'yarn install --immutable'],
    ['Gemfile.lock', 'Gemfile', 'bundle install'],
    ['mix.lock', 'mix.exs', 'mix deps.get'],
  ])('detects the setup from %s', (lockfile, manifest, command) => {
    const root = tempDir()
    writeFileSync(join(root, manifest), '{}')
    writeFileSync(join(root, lockfile), '')
    expect(setupCommand(null, root)).toMatchObject({ command, source: lockfile })
  })

  it('runs no setup without a lockfile or with none', () => {
    expect(setupCommand(null, tempDir())).toBeNull()
    expect(setupCommand({ setup: 'none' }, tempDir())).toBeNull()
    expect(setupCommand({ setup: 'make deps' }, tempDir())).toEqual({
      command: 'make deps',
      source: 'declared',
    })
  })
})
