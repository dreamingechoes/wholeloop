// Exercise the real gate with a fixture runner's recorded timings, without adding a 20s sleep.
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { tempDir } from '../helpers/temp.js'

it.each([20_000, 20_001])('enforces the test file duration limit at %dms', (duration) => {
  const repo = tempDir()
  mkdirSync(join(repo, 'scripts'))
  mkdirSync(join(repo, 'test'))
  const bin = join(repo, 'bin')
  mkdirSync(bin)
  const names = [
    'slow.test.ts',
    'second.test.ts',
    'third.test.ts',
    'fourth.test.ts',
    'fifth.test.ts',
    'sixth.test.ts',
  ]
  const testResults = names.map((name, index) => {
    const file = join(repo, 'test', name)
    writeFileSync(file, 'export const fixture = true\n')
    return { name: file, startTime: 1000, endTime: 1000 + (index === 0 ? duration : 1000 - index) }
  })
  copyFileSync('scripts/check.mjs', join(repo, 'scripts/check.mjs'))
  copyFileSync('scripts/test-budget.mjs', join(repo, 'scripts/test-budget.mjs'))
  writeFileSync(join(repo, 'scripts/build.mjs'), '')
  writeFileSync(
    join(bin, 'npx'),
    `#!/usr/bin/env node
const args = process.argv.slice(2)
if (args[0] === 'vitest') require('node:fs').writeFileSync(args[args.indexOf('--outputFile.json') + 1], ${JSON.stringify(JSON.stringify({ testResults }))})
`,
    { mode: 0o755 },
  )
  const result = spawnSync(process.execPath, ['scripts/check.mjs'], {
    cwd: repo,
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
    encoding: 'utf8',
  })
  const text = result.stdout.trim()
  expect(text).toContain(
    `Five slowest test files:\n  ${(duration / 1000).toFixed(3)}s test/slow.test.ts`,
  )
  expect(text).toContain('test/fifth.test.ts')
  expect(text).not.toContain('test/sixth.test.ts')
  if (duration > 20_000) {
    expect(result.status).toBe(1)
    expect(text).toContain(
      'Test file test/slow.test.ts took 20.001s, over 20s. Split it into smaller scenario files.',
    )
    expect(text.endsWith('CHECK FAIL (test budget)')).toBe(true)
  } else {
    expect(result.status).toBe(0)
    expect(text.split('\n').at(-1)).toMatch(/^CHECK PASS \([\d.]+s\)$/)
  }
})
