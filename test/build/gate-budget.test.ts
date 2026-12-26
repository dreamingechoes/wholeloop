// Exercise the real gate with a fixture runner's recorded timings, without adding a 20s sleep.
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { tempDir } from '../helpers/temp.js'

it.each([
  { ci: false, duration: 20_000, elapsed: 179_000, verdict: 'PASS' },
  { ci: false, duration: 20_001, elapsed: 179_000, verdict: 'FAIL (test budget)' },
  { ci: true, duration: 20_001, elapsed: 190_000, verdict: 'PASS' },
  { ci: false, duration: 20_000, elapsed: 180_000, verdict: 'PASS' },
  { ci: false, duration: 20_000, elapsed: 181_000, verdict: 'PASS' },
  { ci: false, duration: 20_001, elapsed: 181_000, verdict: 'FAIL (test budget)' },
  { ci: true, duration: 20_000, elapsed: 180_000, verdict: 'PASS' },
])(
  'checks file $duration ms and total $elapsed ms with CI=$ci',
  ({ ci, duration, elapsed, verdict }) => {
    const repo = tempDir()
    mkdirSync(join(repo, 'scripts'))
    mkdirSync(join(repo, 'test'))
    const names = [
      'run/slow.test.ts',
      'run/second.test.ts',
      'build/third.test.ts',
      'plan/fourth.test.ts',
      'pr/fifth.test.ts',
      'cli/sixth.test.ts',
      'docs/seventh.test.ts',
    ]
    const testResults = names.map((name, index) => {
      const file = join(repo, 'test', name)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, 'export const fixture = true\n')
      return {
        name: file,
        startTime: 1000,
        endTime: 1000 + (index === 0 ? duration : 1000 - index),
      }
    })
    copyFileSync('scripts/check.mjs', join(repo, 'scripts/check.mjs'))
    copyFileSync('scripts/test-budget.mjs', join(repo, 'scripts/test-budget.mjs'))
    writeFileSync(join(repo, 'scripts/build.mjs'), '')
    // The runner marks completion, so the real gate can measure either side of the total
    // limit without sleeping for that long in a test of the gate's own policy.
    writeFileSync(
      join(repo, 'clock.mjs'),
      `import { existsSync } from 'node:fs'\nDate.now = () => existsSync('finished') ? ${elapsed} : 0\n`,
    )
    const tools = join(repo, 'node_modules', '.bin')
    mkdirSync(tools, { recursive: true })
    for (const tool of ['biome', 'tsc']) writeExecutable(join(tools, tool), '#!/bin/sh\n')
    writeExecutable(
      join(tools, 'vitest'),
      `#!/usr/bin/env node
const args = process.argv.slice(2)
const { writeFileSync } = require('node:fs')
writeFileSync(args[args.indexOf('--outputFile.json') + 1], ${JSON.stringify(JSON.stringify({ testResults }))})
writeFileSync('finished', '')
`,
    )
    const env: NodeJS.ProcessEnv = { ...process.env }
    if (ci) env.CI = 'true'
    else delete env.CI
    const result = spawnSync(process.execPath, ['--import', './clock.mjs', 'scripts/check.mjs'], {
      cwd: repo,
      env,
      encoding: 'utf8',
    })
    const text = result.stdout.trim()
    expect(text).toContain(`Total test file time: ${((duration + 5979) / 1000).toFixed(3)}s`)
    // The second file counts for its folder. The sixth folder is left out.
    expect(text).toContain(
      `Five slowest test folders:\n  ${((duration + 999) / 1000).toFixed(3)}s test/run\n  0.998s test/build\n`,
    )
    expect(text).toContain('test/cli\nFive slowest test files:')
    expect(text).toContain(
      `Five slowest test files:\n  ${(duration / 1000).toFixed(3)}s test/run/slow.test.ts`,
    )
    expect(text).toContain('test/pr/fifth.test.ts')
    expect(text).not.toContain('test/cli/sixth.test.ts')
    const message =
      'Test file test/run/slow.test.ts took 20.001s, over 20s. Split it into smaller scenario files.'
    if (!ci && duration > 20_000) expect(text).toContain(message)
    else expect(text).not.toContain(message)
    const warning = `The gate took ${(elapsed / 1000).toFixed(1)}s. Reduce the work in the gate.`
    if (!ci && elapsed >= 180_000) expect(text).toContain(warning)
    else expect(text).not.toContain('Reduce the work in the gate.')
    // 179 seconds leave one. Past the limit there is nothing left, and a hosted runner has no limit.
    if (!ci && elapsed < 180_000)
      expect(text).toContain("\nMargin: 1.0s left before the gate's 180s limit.\nCHECK ")
    else expect(text).not.toContain('Margin:')
    if (verdict === 'PASS') {
      expect(result.status).toBe(0)
      expect(text.split('\n').at(-1)).toMatch(/^CHECK PASS \([\d.]+s\)$/)
    } else {
      expect(result.status).toBe(1)
      expect(text.split('\n').at(-1)).toBe(`CHECK ${verdict}`)
    }
  },
)
