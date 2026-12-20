// The smoke harness can run its whole fixture in the gate without spending any client quota.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { tempDir } from '../helpers/temp.js'

const script = ['scripts/smoke.mjs', '--client', 'opencode']

it('refuses before starting a client unless quota use is confirmed', () => {
  const out = tempDir()
  const result = spawnSync(process.execPath, [...script, '--out', out], { encoding: 'utf8' })
  expect(result.status).toBe(3)
  expect(result.stderr).toContain('it spends client quota')
  expect(existsSync(join(out, 'smoke.md'))).toBe(false)
  expect(readFileSync('scripts/check.mjs', 'utf8')).not.toContain('smoke.mjs')
})
