// The local gate: the quick steps together and then the tests, with one final line to trust.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileBudget } from './test-budget.mjs'

const steps = [
  ['lint', ['npx', 'biome', 'check', '.']],
  ['typecheck', ['npx', 'tsc', '--noEmit']],
  ['build', ['node', 'scripts/build.mjs']],
]
const GATE_LIMIT_MS = 60_000
const started = Date.now()
// Hosted runners vary in speed. They report the same timings and still require passing tests.
const enforce = !process.env.CI
function failed(step) {
  console.log(`CHECK FAIL (${step})`)
  process.exitCode = 1
}
/** Holds the output until the step ends, so that steps running together do not mix their lines. */
const quietly = ([command, ...args]) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const output = []
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk) => output.push(chunk))
    child.on('error', (error) => resolve({ status: 1, output: `${error.message}\n` }))
    child.on('close', (status) => resolve({ status, output: Buffer.concat(output) }))
  })
async function run() {
  // None of the three reads what another writes. The tests wait for them, because they use the build
  // and need every core for themselves.
  const results = await Promise.all(steps.map(([, command]) => quietly(command)))
  for (const [index, { status, output }] of results.entries()) {
    process.stdout.write(output)
    if (status !== 0) return failed(steps[index][0])
  }
  const folder = mkdtempSync(join(tmpdir(), 'wl-gate-'))
  const report = join(folder, 'tests.json')
  try {
    const result = spawnSync(
      'npx',
      ['vitest', 'run', '--reporter', 'default', '--reporter', 'json', '--outputFile.json', report],
      { stdio: 'inherit', env: { ...process.env, WL_TEST_CLI_BUILT: '1' } },
    )
    let budget
    try {
      budget = fileBudget(JSON.parse(readFileSync(report, 'utf8')), process.cwd(), enforce)
    } catch {
      console.log('Test file timings could not be read. Inspect the Vitest report.')
      return failed('test')
    }
    const elapsed = Date.now() - started
    const slowGate = enforce && elapsed >= GATE_LIMIT_MS
    if (slowGate)
      console.log(`The gate took ${(elapsed / 1000).toFixed(1)}s. Reduce the work in the gate.`)
    console.log(budget.lines.join('\n'))
    // Seen in every run, so that a loss of margin is noticed before the limit is reached.
    if (enforce && !slowGate)
      console.log(
        `Margin: ${((GATE_LIMIT_MS - elapsed) / 1000).toFixed(1)}s left before the gate's ${GATE_LIMIT_MS / 1000}s limit.`,
      )
    if (result.status !== 0) return failed('test')
    if (!budget.passed) return failed('test budget')
    console.log(`CHECK PASS (${(elapsed / 1000).toFixed(1)}s)`)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
await run()
