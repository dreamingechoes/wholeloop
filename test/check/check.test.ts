import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectChecks } from '../../src/check/detect.js'
import { runChecks } from '../../src/check/run.js'
import { relevantLines } from '../../src/check/summary.js'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { tempRepo } from '../helpers/temp.js'

const pkg = (scripts: Record<string, string>) => JSON.stringify({ name: 'fixture', scripts })
const config = (value: unknown) => ({ '.wholeloop/config.json': JSON.stringify(value) })
const repo = (files: Record<string, string>) => {
  const dir = tempRepo({ 'README.md': '# fixture\n' })
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true })
    writeFileSync(join(dir, name), content)
  }
  return dir
}

describe('check detection', () => {
  it.each([
    ['test only', { 'package.json': pkg({ test: 'x' }) }, ['test: npm run test']],
    [
      'all three, in order',
      { 'package.json': pkg({ test: 'x', lint: 'x', typecheck: 'x' }) },
      ['typecheck: npm run typecheck', 'lint: npm run lint', 'test: npm run test'],
    ],
    ['types alias', { 'package.json': pkg({ types: 'x' }) }, ['typecheck: npm run types']],
    ['tsc alias', { 'package.json': pkg({ tsc: 'x' }) }, ['typecheck: npm run tsc']],
    [
      'pnpm lockfile',
      { 'package.json': pkg({ test: 'x' }), 'pnpm-lock.yaml': '' },
      ['test: pnpm run test'],
    ],
    [
      'yarn lockfile',
      { 'package.json': pkg({ test: 'x' }), 'yarn.lock': '' },
      ['test: yarn run test'],
    ],
    [
      'bun lockfile',
      { 'package.json': pkg({ test: 'x' }), 'bun.lock': '' },
      ['test: bun run test'],
    ],
    [
      'config overrides package.json',
      {
        'package.json': pkg({ test: 'x' }),
        ...config({ checks: [{ name: 'unit', command: 'make test' }] }),
      },
      ['unit: make test'],
    ],
    ['no checks', { 'package.json': pkg({ build: 'x' }) }, []],
    ['no package.json', {}, []],
  ])('%s', (_name, files, expected) => {
    const found = detectChecks(repo(files))
    expect(found.checks.map((check) => `${check.name}: ${check.command}`)).toEqual(expected)
  })

  it('refuses a config entry without a command', () => {
    expect(() => detectChecks(repo(config({ checks: [{ name: 'x' }] })))).toThrow(
      'checks[0] needs a name and a command',
    )
  })
})

describe('failure summaries', () => {
  const fixture = (name: string) => readFileSync(join('test', 'fixtures', 'outputs', name), 'utf8')
  it.each([
    ['vitest-failure.txt', 'collapses spaces', "expected 'a  b' to be 'a b'"],
    ['jest-failure.txt', 'collapses spaces', 'Expected: "a b"'],
    ['nodetest-failure.txt', 'collapses spaces', "'a  b' !== 'a b'"],
  ])('%s names the failing test and its assertion within 30 lines', (file, test, assertion) => {
    const lines = relevantLines(fixture(file))
    const text = lines.join('\n')
    expect(lines.length).toBeLessThanOrEqual(30)
    expect(text).toContain(test)
    expect(text).toContain(assertion)
    expect(text).not.toMatch(/node:internal|node:async_hooks/)
  })

  it('keeps the explanation that follows a failure marker', () => {
    const text = relevantLines(fixture('jest-config-error.txt')).join('\n')
    expect(text).toContain('Validation Error')
    expect(text).toContain('jest-environment-jsdom cannot be found')
  })

  it('falls back to the tail when nothing looks like a failure', () => {
    const output = Array.from({ length: 50 }, (_, index) => `line ${index}`).join('\n')
    expect(relevantLines(output, 3)).toEqual(['line 47', 'line 48', 'line 49'])
  })

  it('strips colour codes', () => {
    expect(relevantLines('\u001b[31mFAIL\u001b[39m a.test.ts > b')).toEqual(['FAIL a.test.ts > b'])
  })
})

const failingNodeTest = {
  'package.json': pkg({ test: 'node --test' }),
  'titles.test.js': [
    "const { test } = require('node:test')",
    "const assert = require('node:assert/strict')",
    "test('collapses spaces', () => assert.equal('a  b'.trim(), 'a b'))",
    '',
  ].join('\n'),
}

describe('wl check', () => {
  it('runs a real failing node:test suite and summarises it', async () => {
    const io = memoryIo(repo(failingNodeTest), process.env)
    expect(await run(['check'], io)).toBe(1)
    const text = io.stdout.join('\n')
    expect(text).toMatch(/^✗ test {2}\d+\.\ds/)
    expect(text).toContain('collapses spaces')
    expect(text).toContain("'a  b' !== 'a b'")
    expect(text.split('\n').at(-1)).toBe('FAIL (1 of 1 checks)')
    expect(text.split('\n').length).toBeLessThanOrEqual(33)
  })

  it('runs a real failing Vitest suite declared in the config', async () => {
    const vitest = resolve('node_modules', '.bin', 'vitest')
    const dir = repo({
      ...config({ checks: [{ name: 'unit', command: `${vitest} run --globals --root .` }] }),
      'titles.test.js': "test('collapses spaces', () => { expect('a  b'.trim()).toBe('a b') })\n",
    })
    const io = memoryIo(dir, process.env)
    expect(await run(['check', '--json'], io)).toBe(1)
    const payload = JSON.parse(io.stdout.join(''))
    expect(payload.schema).toBe('wholeloop/check@1')
    expect(payload.checks[0].summary.join('\n')).toContain("expected 'a  b' to be 'a b'")
  })

  it('passes and prints the summary line', async () => {
    const dir = repo({ 'package.json': pkg({ test: 'node -e ""' }) })
    const io = memoryIo(dir, process.env)
    expect(await run(['check'], io)).toBe(0)
    expect(io.stdout.join('\n')).toMatch(/^✓ test {2}\d+\.\ds\nPASS \(1 checks, \d+\.\ds\)$/)
  })

  it('prints check@1 with every documented field', async () => {
    const io = memoryIo(repo({ 'package.json': pkg({ test: 'node -e ""' }) }), process.env)
    await run(['check', '--json'], io)
    const payload = JSON.parse(io.stdout.join(''))
    expect(Object.keys(payload).sort()).toEqual(['checks', 'durationMs', 'passed', 'schema'])
    expect(Object.keys(payload.checks[0]).sort()).toEqual(
      ['command', 'durationMs', 'exitCode', 'name', 'summary', 'timedOut'].sort(),
    )
  })

  it('lists what would run without running it', async () => {
    const dir = repo({ 'package.json': pkg({ test: 'touch ran', lint: 'touch ran' }) })
    const io = memoryIo(dir, process.env)
    expect(await run(['check', '--list'], io)).toBe(0)
    expect(io.stdout).toEqual(['lint: npm run lint\ntest: npm run test'])
    expect(existsSync(join(dir, 'ran'))).toBe(false)
  })

  it('stops at the first failure with --bail', async () => {
    const dir = repo(
      config({
        checks: [
          { name: 'a', command: 'exit 1' },
          { name: 'b', command: 'touch ran' },
        ],
      }),
    )
    const io = memoryIo(dir, process.env)
    expect(await run(['check', '--bail', '--json'], io)).toBe(1)
    expect(JSON.parse(io.stdout.join('')).checks).toHaveLength(1)
    expect(existsSync(join(dir, 'ran'))).toBe(false)
  })

  it('refuses with exit code 3 when there are no checks', async () => {
    const io = memoryIo(repo({ 'package.json': pkg({}) }), process.env)
    expect(await run(['check'], io)).toBe(3)
    expect(io.stderr.join('')).toContain('No checks found.')
  })

  it('refuses outside a git repository', async () => {
    const io = memoryIo('/', process.env)
    expect(await run(['check'], io)).toBe(3)
  })

  it('stops a check that outlives its timeout, together with a child that ignores SIGTERM', async () => {
    const dir = repo({})
    const report = await runChecks(
      [{ name: 'slow', command: "trap '' TERM; sleep 30 & echo $! > child.pid; wait" }],
      { cwd: dir, env: process.env, timeoutMs: 300, killGraceMs: 200 },
    )
    expect(report.passed).toBe(false)
    expect(report.checks[0]).toMatchObject({ timedOut: true, exitCode: null })
    expect(report.checks[0]?.summary[0]).toBe('Timed out after 0s.')
    const child = Number(readFileSync(join(dir, 'child.pid'), 'utf8'))
    expect(() => process.kill(child, 0)).toThrow()
  })
})
