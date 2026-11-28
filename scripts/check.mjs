// The local gate: every step in order, stopping at the first failure, with one final line to trust.
import { spawnSync } from 'node:child_process'

const steps = [
  ['lint', ['npx', 'biome', 'check', '.']],
  ['typecheck', ['npx', 'tsc', '--noEmit']],
  ['build', ['node', 'scripts/build.mjs']],
  ['test', ['npx', 'vitest', 'run']],
]

const started = Date.now()
for (const [name, [command, ...args]] of steps) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.status !== 0) {
    console.log(`CHECK FAIL (${name})`)
    process.exit(1)
  }
}
console.log(`CHECK PASS (${((Date.now() - started) / 1000).toFixed(1)}s)`)
