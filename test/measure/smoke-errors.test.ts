// The smoke harness can run its whole fixture in the gate without spending any client quota.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { tempDir } from '../helpers/temp.js'

it.each(['claude', 'opencode'])('passes the model to %s and reports the native error', (name) => {
  const bin = tempDir()
  const out = tempDir()
  writeFileSync(
    join(bin, name),
    `#!/bin/sh
if [ "$1" = --version ]; then printf '%s\\n' 'fixture v1'; exit 0; fi
while [ "$#" -gt 0 ]; do
  if [ "$1" = --model ] && [ "$2" = test-model ]; then
    printf '%s\\n' '${name === 'claude' ? '{"type":"result","is_error":true,"errors":["Provider sign-in expired"]}' : '{"type":"error","error":{"data":{"message":"Provider sign-in expired"}}}'}'
    exit 1
  fi
  shift
done
exit 2
`,
    { mode: 0o755 },
  )
  const result = spawnSync(
    process.execPath,
    ['scripts/smoke.mjs', '--client', name, '--model', 'test-model', '--confirm', '--out', out],
    {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
    },
  )
  expect(result.status).toBe(1)
  const report = readFileSync(join(out, 'smoke.md'), 'utf8')
  expect(report).toContain(`Client: ${name} (fixture v1).`)
  expect(report).toContain('Model: test-model.')
  expect(report).toContain('Plan: Provider sign-in expired')
  // Without --flow, one report holds both.
  expect(report).toMatch(/^## Standalone smoke run[\s\S]*^## Initiative smoke run/m)
  expect(report.split('Provider sign-in expired')).toHaveLength(3)
})
