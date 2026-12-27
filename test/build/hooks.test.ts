// The repository's commit hooks run on every commit wl makes (#51), with fixture hooks written in
// Node so they behave the same on every platform.
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { IN_CHECKOUT, repeatFixture, run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const MESSAGE = 'fix(titles): collapse repeated spaces'
const COLLAPSE_TEST = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
const FIXED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"

/** Writes an executable Node hook. `body` runs with fs, execFileSync and args in scope. */
function hook(dir: string, name: string, body: string): void {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, name)
  writeFileSync(
    path,
    `#!/usr/bin/env node
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const args = process.argv.slice(2)
${body}
`,
  )
  chmodSync(path, 0o755)
}

// Appends a marker unless it is there, and stages the file again, as lint-staged does.
const FORMATTER = `const file = 'titles.js'
const text = fs.readFileSync(file, 'utf8')
if (!text.endsWith('// formatted\\n')) {
  fs.writeFileSync(file, text + '// formatted\\n')
  execFileSync('git', ['add', file])
}`

async function approved(
  files: Record<string, string> = {},
  beforeApprove: (io: () => ReturnType<typeof memoryIo>) => Promise<unknown> = async () => {},
) {
  const repo = tempRepo({
    ...IN_CHECKOUT,
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    ...files,
  })
  const store = tempDir()
  const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store })
  await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces in titles'], io())
  writeFileSync(specPath(repo, SLUG), SPEC)
  await beforeApprove(io)
  expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
  const state = () => findRun(store, repo, SLUG)
  return { repo, store, io, state, hooks: join(repo, '.git', 'hooks') }
}

async function preparePassing() {
  const context = await approved({
    '.wholeloop/config.json': JSON.stringify({
      worktrees: 'off',
      checks: [{ name: 'test', command: 'node titles.test.js' }],
    }),
  })
  expect(await run(['build', 'start', SLUG], context.io())).toBe(0)
  writeFileSync(join(context.repo, 'titles.test.js'), titleTests(COLLAPSE_TEST))
  writeFileSync(join(context.repo, 'titles.js'), FIXED)
  expect(await run(['check', '--for', SLUG], context.io())).toBe(0)
  return context
}

const passing = repeatFixture(preparePassing, ({ repo, store }) => [repo, store])

const commit = (io: () => ReturnType<typeof memoryIo>, ...extra: string[]) => {
  const out = io()
  return run(['build', 'commit', SLUG, '--message', MESSAGE, ...extra], out).then((code) => ({
    code,
    out,
  }))
}

describe('pre-commit', () => {
  it('runs on the staged change, and the commit records that it passed', async () => {
    const { repo, io, state, hooks } = await passing()
    const staged = join(tempDir(), 'staged.txt')
    hook(
      hooks,
      'pre-commit',
      `fs.writeFileSync(${JSON.stringify(staged)}, execFileSync('git', ['diff', '--cached', '--name-only'], { encoding: 'utf8' }))`,
    )
    const { code, out } = await commit(io)
    expect(code).toBe(0)
    expect(readFileSync(staged, 'utf8').trim().split('\n')).toEqual(['titles.js', 'titles.test.js'])
    expect(out.stdout.join('\n')).toContain("The repository's pre-commit hook passed.")
    expect(sh(repo, 'git', ['rev-parse', 'HEAD^{tree}'])).toBe(state()?.lastCheck?.tree)
    expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('')
  })

  it('stops the commit when it fails, with its output and a next step', async () => {
    const { repo, io, state, hooks } = await passing()
    hook(hooks, 'pre-commit', "console.error('titles.js: missing semicolon'); process.exit(1)")
    const head = sh(repo, 'git', ['rev-parse', 'HEAD'])
    const { code, out } = await commit(io)
    expect(code).toBe(3)
    expect(out.stderr.join('')).toBe(
      [
        'The pre-commit hook failed, so nothing was committed.',
        'titles.js: missing semicolon',
        `Next: fix what the hook reports, then run wl check --for ${SLUG}`,
      ].join('\n'),
    )
    expect(sh(repo, 'git', ['rev-parse', 'HEAD'])).toBe(head)
    expect(sh(repo, 'git', ['diff', '--cached', '--name-only'])).toBe('')
    expect(state()?.phase).toBe('building')
  })

  it('stops the commit when it changes a file, and commits once the checks pass again', async () => {
    const { repo, io, state, hooks } = await passing()
    hook(hooks, 'pre-commit', FORMATTER)
    const head = sh(repo, 'git', ['rev-parse', 'HEAD'])
    const refused = await commit(io)
    expect(refused.code).toBe(3)
    expect(refused.out.stderr.join('')).toBe(
      [
        'The pre-commit hook changed titles.js, so nothing was committed.',
        `Next: wl check --for ${SLUG}`,
      ].join('\n'),
    )
    expect(sh(repo, 'git', ['rev-parse', 'HEAD'])).toBe(head)
    expect(readFileSync(join(repo, 'titles.js'), 'utf8')).toBe(`${FIXED}// formatted\n`)

    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    const { code } = await commit(io)
    expect(code).toBe(0)
    expect(sh(repo, 'git', ['show', 'HEAD:titles.js'])).toBe(`${FIXED}// formatted`)
    expect(sh(repo, 'git', ['rev-parse', 'HEAD^{tree}'])).toBe(state()?.lastCheck?.tree)
    expect(state()).toMatchObject({ phase: 'committed', attempts: 2 })
  })

  it('is found under core.hooksPath', async () => {
    const repo = tempRepo({
      ...IN_CHECKOUT,
      'README.md': '# fixture\n',
    })
    hook(join(repo, '.githooks'), 'pre-commit', 'process.exit(1)')
    sh(repo, 'git', ['config', 'core.hooksPath', '.githooks'])
    const { findHook } = await import('../../src/build/hooks.js')
    expect(findHook(repo, 'pre-commit')).toBe(join(repo, '.githooks', 'pre-commit'))
    expect(findHook(repo, 'commit-msg')).toBeNull()
    writeFileSync(join(repo, '.githooks', 'commit-msg'), 'not executable')
    expect(findHook(repo, 'commit-msg')).toBeNull()
  })
})

describe('commit-msg', () => {
  it('stops the commit when it rejects the message', async () => {
    const { repo, io, hooks } = await passing()
    hook(hooks, 'commit-msg', "console.error('subject must mention a ticket'); process.exit(1)")
    const head = sh(repo, 'git', ['rev-parse', 'HEAD'])
    const { code, out } = await commit(io)
    expect(code).toBe(3)
    const lines = out.stderr.join('').split('\n')
    expect(lines.slice(0, 2)).toEqual([
      'The commit-msg hook rejected the message, so nothing was committed.',
      'subject must mention a ticket',
    ])
    expect(lines.at(-1)).toMatch(/^Next: wl build commit /)
    expect(sh(repo, 'git', ['rev-parse', 'HEAD'])).toBe(head)
  })

  it('commits the message as the hook leaves it, and the JSON lists every hook that ran', async () => {
    const { repo, io, state, hooks } = await passing()
    hook(hooks, 'pre-commit', '')
    hook(hooks, 'commit-msg', "fs.appendFileSync(args[0], '\\nHook-Checked: yes\\n')")
    const { code, out } = await commit(io, '--json')
    expect(code).toBe(0)
    expect(JSON.parse(out.stdout.join(''))).toMatchObject({ hooks: ['pre-commit', 'commit-msg'] })
    expect(sh(repo, 'git', ['log', '-1', '--format=%B'])).toMatch(/\n\nHook-Checked: yes$/)
    expect(sh(repo, 'git', ['log', '-1', '--format=%s'])).toBe(MESSAGE)
    expect(state()?.phase).toBe('committed')
  })

  it('keeps a co-author that the hook adds, and names the one that it left out (#481)', async () => {
    const { repo, io, hooks } = await passing()
    const added = 'Co-authored-by: Sam Example <sam@example.com>'
    hook(hooks, 'commit-msg', `fs.appendFileSync(args[0], '\\n${added}\\n')`)
    const own = 'Co-Authored-By: Example Assistant <noreply@example.com>'
    const { code, out } = await commit(io, '--why', `Spaces repeat.\n\n${own}`, '--json')
    expect(code).toBe(0)
    expect(JSON.parse(out.stdout.join('')).leftOut).toEqual([own])
    const body = sh(repo, 'git', ['log', '-1', '--format=%B'])
    expect(body).toMatch(new RegExp(`\\n\\n${added}$`))
    expect(body).not.toContain('Example Assistant')
  })
})

describe('the commit that declares the checks', () => {
  const withConfig = repeatFixture(
    async () => {
      // Approval needs a check to exist, so it is declared before, and left uncommitted.
      return approved({ 'package.json': JSON.stringify({ name: 'fixture' }) }, async (io) =>
        expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0),
      )
    },
    ({ repo, store }) => [repo, store],
  )

  it('goes through the hooks', async () => {
    const { repo, io, hooks } = await withConfig()
    const subjects = join(tempDir(), 'subjects.txt')
    hook(
      hooks,
      'commit-msg',
      `fs.appendFileSync(${JSON.stringify(subjects)}, fs.readFileSync(args[0], 'utf8').split('\\n')[0] + '\\n')`,
    )
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    const start = ['build', 'start', SLUG, '--settings', 'commit']
    await refusedElsewhere('build/settings-choice 1', start, io())
    expect(await run(start, io())).toBe(0)
    expect(readFileSync(subjects, 'utf8')).toBe(
      'chore(wholeloop): declare the checks for this project\n',
    )
    expect(sh(repo, 'git', ['log', '-1', '--format=%s'])).toBe(
      'chore(wholeloop): declare the checks for this project',
    )
  })

  it('refuses the start before switching branch when pre-commit changes the config', async () => {
    const { repo, io, state, hooks } = await withConfig()
    hook(
      hooks,
      'pre-commit',
      `const file = '.wholeloop/config.json'
const text = fs.readFileSync(file, 'utf8')
if (!text.startsWith('{ ')) fs.writeFileSync(file, '{ ' + text.slice(1))`,
    )
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    const out = io()
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      [
        'The pre-commit hook changed .wholeloop/config.json, so nothing was committed.',
        `Next: wl build start ${SLUG}`,
      ].join('\n'),
    )
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe('main')
    expect(state()?.branch).toBeNull()

    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], io())).toBe(0)
    expect(sh(repo, 'git', ['show', '--name-only', '--format=%s', 'HEAD'])).toBe(
      'chore(wholeloop): declare the checks for this project\n\n.wholeloop/config.json',
    )
  })
})

it('runs the pre-push gate without the calling worktree’s Git variables', () => {
  const bin = tempDir()
  hook(
    bin,
    'npm',
    `
if (['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE'].some((key) => key in process.env))
  process.exit(1)
console.log(args.join(' '))
  `,
  )
  const result = spawnSync('.githooks/pre-push', {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      GIT_DIR: bin,
      GIT_COMMON_DIR: bin,
      GIT_INDEX_FILE: join(bin, 'index'),
      GIT_WORK_TREE: bin,
    },
  })
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout.trim()).toBe('run check --silent')
})
