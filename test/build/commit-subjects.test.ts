// The repository's hook and CI invoke the same script. Exercise its public command with a table.
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

it.each([
  ['feat: add a command', true],
  ['fix(run): keep the spec in its checkout', true],
  ['ci(check)!: change the gate', true],
  ['docs: explain Node support', true],
  ['fix: Add a command', false],
  ['feature: add a command', false],
  ['fix: add a command.', false],
  ['fix: ', false],
  ['fix: add  a command', false],
  [`fix: ${'a'.repeat(68)}`, false],
  ['Merge branch main', false],
])('checks %j', (subject, ok) => {
  const result = spawnSync(
    process.execPath,
    ['scripts/commit-subjects.mjs', '--subjects', subject],
    { encoding: 'utf8' },
  )
  expect(result.status).toBe(ok ? 0 : 1)
})
