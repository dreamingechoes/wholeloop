// Runs the tests 400 days ahead (#670). A date written in a test passes until it arrives, and then the
// gate fails for everybody with no change in the code. Here it fails on the day when it is written.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

// Their processes cannot receive another clock, so they would compare two different days.
const LEFT_OUT = [
  // The turns of these start with an empty environment, which is what they check.
  'test/run/environment*.test.ts',
  'test/factory/isolation.test.ts',
  'test/factory/tracker-recipes.test.ts',
  // The invented project of a trial starts with an empty environment too, and here days go by in it.
  'test/rehearse/after.test.ts',
  // It reads the place that Node.js gives for an error, and a preloaded module changes it.
  'test/build/sensitivity-files.test.ts',
]
const clock = new URL('./later-clock.mjs', import.meta.url).href
const child = spawn(
  join('node_modules', '.bin', 'vitest'),
  ['run', ...LEFT_OUT.flatMap((files) => ['--exclude', files]), ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      WHOLELOOP_TEST_CLOCK: clock,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${clock}`,
    },
  },
)
child.on('error', ({ message }) => {
  console.error(message)
  process.exitCode = 1
})
child.on('close', (status) => {
  process.exitCode = status ?? 1
})
