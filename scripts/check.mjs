// The local gate: the tests start with the build, beside the quick steps, with one final line to trust.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileBudget } from './test-budget.mjs'
import { missingFromEnvironment } from './test-environment.mjs'

// Called by path, because npx takes longer to find a tool than some of them take to start.
const tool = (name) => join('node_modules', '.bin', name)
const steps = [
  ['lint', [tool('biome'), 'check', '.']],
  ['typecheck', [tool('tsc'), '--noEmit']],
  ['layers', ['node', join('scripts', 'layers.mjs')]],
  ['size', ['node', join('scripts', 'size.mjs')]],
  ['explained', ['node', join('scripts', 'explained.mjs')]],
  ['map', ['node', join('scripts', 'code-map.mjs')]],
  ['outside', ['node', join('scripts', 'outside.mjs')]],
]
const GATE_LIMIT_MS = 360_000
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
/** The tests write to the terminal as they go. */
function startTests(report, ...only) {
  const child = spawn(
    tool('vitest'),
    ['run', '--reporter', 'default', '--reporter', 'json', '--outputFile.json', report, ...only],
    { stdio: 'inherit', env: { ...process.env, WHOLELOOP_TEST_CLI_BUILT: '1' } },
  )
  const ended = new Promise((resolve) => {
    child.on('error', () => resolve(1))
    child.on('close', (status) => resolve(status ?? 1))
  })
  // An interrupt, and not a kill, lets the runner remove its temporary folder.
  return { ended, stop: () => child.kill('SIGINT') }
}
async function run() {
  const missing = await missingFromEnvironment()
  if (missing) {
    console.log(missing.join('\n'))
    return failed('environment')
  }
  // The tests need the build and nothing else. The others read only the sources, and leave most
  // cores idle, so waiting for them would add their time to every gate.
  const reading = steps.map(async ([step, command]) => ({ step, ...(await quietly(command)) }))
  const built = await quietly(['node', 'scripts/build.mjs'])
  process.stdout.write(built.output)
  if (built.status !== 0) return failed('build')
  const folder = mkdtempSync(join(tmpdir(), 'wl-gate-'))
  const report = join(folder, 'tests.json')
  try {
    const tests = startTests(report)
    let broken
    for (const quick of reading)
      quick.then((result) => {
        if (result.status === 0) return
        broken ??= result
        tests.stop()
      })
    const status = await tests.ended
    // Printed after the tests, so that a failure stays next to the final line.
    for (const { output } of await Promise.all(reading)) process.stdout.write(output)
    if (broken) return failed(broken.step)
    const elapsed = Date.now() - started
    // With one worker, so that what is measured is the file and not the ones beside it.
    const alone = async (names) => {
      console.log(`Measuring again, alone: ${names.join(', ')}`)
      const own = join(folder, 'alone.json')
      const again = await startTests(own, '--maxWorkers', '1', ...names).ended
      return again === 0 ? JSON.parse(readFileSync(own, 'utf8')) : undefined
    }
    let budget
    try {
      const all = JSON.parse(readFileSync(report, 'utf8'))
      // A run that already failed says which test, and measuring it again would only delay that.
      budget = await fileBudget(all, process.cwd(), enforce && status === 0, alone)
    } catch {
      console.log('Test file timings could not be read. Inspect the Vitest report.')
      return failed('test')
    }
    const slowGate = enforce && elapsed >= GATE_LIMIT_MS
    if (slowGate)
      console.log(`The gate took ${(elapsed / 1000).toFixed(1)}s. Reduce the work in the gate.`)
    console.log(budget.lines.join('\n'))
    // Seen in every run, so that a loss of margin is noticed before the limit is reached.
    if (enforce && !slowGate)
      console.log(
        `Margin: ${((GATE_LIMIT_MS - elapsed) / 1000).toFixed(1)}s left before the gate's ${GATE_LIMIT_MS / 1000}s limit.`,
      )
    if (status !== 0) return failed('test')
    if (!budget.passed) return failed('test budget')
    console.log(`CHECK PASS (${(elapsed / 1000).toFixed(1)}s)`)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
await run()
