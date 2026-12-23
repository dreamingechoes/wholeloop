// Runs one flow of the smoke harness with a fixture client. Each flow has its own test file, so
// that they run at the same time and a busy machine does not take one file past its limit.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

// Hosted runners take longer to launch the native fixture processes for a complete flow.
// The local gate still enforces the much tighter file budget.
export const timeout = process.env.CI ? 90_000 : 35_000

export function runFlow(flow: 'change' | 'initiative') {
  const bin = tempDir()
  const out = tempDir()
  const audit = join(out, 'fixture.json')
  const personal = tempDir()
  const unrelated = tempRepo()
  const database = join(personal, 'records.db')
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/smoke/opencode.mjs', 'utf8'))
  const result = spawnSync(
    process.execPath,
    [
      ...['scripts/smoke.mjs', '--client', 'opencode', '--model', 'test-model'],
      ...['--flow', flow, '--confirm', '--out', out],
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        WHOLELOOP_HOME: personal,
        OPENCODE_DB: database,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        WL_SMOKE_TEST_TRACE: audit,
        WL_SMOKE_EXPECT_MODEL: 'test-model',
        WL_SMOKE_TEST_OUTSIDE: unrelated,
      },
    },
  )
  const file = join(out, 'smoke.md')
  const report = existsSync(file) ? readFileSync(file, 'utf8') : ''
  return { result, report, audit, personal, unrelated, database }
}
