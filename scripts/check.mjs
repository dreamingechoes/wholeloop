// The local gate: every step in order, stopping at the first failure, with one final line to trust.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileBudget } from './test-budget.mjs'

const steps = [
  ['lint', ['npx', 'biome', 'check', '.']],
  ['typecheck', ['npx', 'tsc', '--noEmit']],
  ['build', ['node', 'scripts/build.mjs']],
]
const started = Date.now()
function failed(step) {
  console.log(`CHECK FAIL (${step})`)
  process.exitCode = 1
}
function run() {
  for (const [name, [command, ...args]] of steps) {
    const result = spawnSync(command, args, { stdio: 'inherit' })
    if (result.status !== 0) return failed(name)
  }
  const folder = mkdtempSync(join(tmpdir(), 'wl-gate-'))
  const report = join(folder, 'tests.json')
  try {
    const result = spawnSync(
      'npx',
      ['vitest', 'run', '--reporter', 'default', '--reporter', 'json', '--outputFile.json', report],
      { stdio: 'inherit' },
    )
    let budget
    try {
      budget = fileBudget(JSON.parse(readFileSync(report, 'utf8')), process.cwd())
    } catch {
      console.log('Test file timings could not be read. Inspect the Vitest report.')
      return failed('test')
    }
    console.log(budget.lines.join('\n'))
    if (result.status !== 0) return failed('test')
    if (!budget.passed) return failed('test budget')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  console.log(`CHECK PASS (${((Date.now() - started) / 1000).toFixed(1)}s)`)
}
run()
