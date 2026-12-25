// The tools that measure are bundled when they start, so nothing else in the gate loads them.
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

it.concurrent.each(['guides', 'research', 'specs'])(
  'measure:%s loads, and spends nothing without a confirmation',
  (name) => {
    const { status, stderr } = spawnSync(
      process.execPath,
      ['scripts/measure.mjs', `measure/${name}/run.ts`],
      { encoding: 'utf8' },
    )
    expect(stderr).toContain('Refusing to run the measurement')
    expect(status).toBe(3)
  },
)
