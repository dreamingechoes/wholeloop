// The native fixture drives the entire loop while the audit records only project commands.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { SPEC } from '../helpers/flow.js'
import { run as git, tempDir } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'

it('wraps all project commands including the trial in a native run, and leaves host work local', async () => {
  const f = await fixture('spec')
  const audit = join(tempDir(), 'calls.jsonl')
  const wrapper = join(tempDir(), 'project-wrapper')
  writeFileSync(
    wrapper,
    `#!/usr/bin/env node
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const command = process.env.WHOLELOOP_COMMAND
const worktree = process.env.WHOLELOOP_WORKTREE
fs.appendFileSync(${JSON.stringify(audit)}, JSON.stringify({ command, worktree, cwd: process.cwd() }) + '\\n')
const child = spawnSync('sh', ['-c', command], { cwd: worktree, stdio: 'inherit' })
process.exit(child.status ?? 1)
`,
    { mode: 0o755 },
  )
  expect((await f.invoke(['config', 'bind', 'run.project', 'command', wrapper])).code).toBe(0)
  // Keep the package-manager check in this scenario: the wrapper's command log is part of the proof.
  expect((await f.invoke(['config', 'add-check', 'test', 'npm run test', '--replace'])).code).toBe(
    0,
  )
  expect((await f.invoke(['config', 'set', 'setup', 'printf setup'])).code).toBe(0)
  expect((await f.invoke(['config', 'set', 'format', 'printf format'])).code).toBe(0)
  expect((await f.invoke(['config', 'set', 'test-sensitivity', 'required'])).code).toBe(0)
  mkdirSync(join(f.root, '.github'), { recursive: true })
  writeFileSync(join(f.root, '.github', 'pull_request_template.md'), '## Why\n\n## Verification\n')
  git(f.root, 'git', ['add', '-A'])
  git(f.root, 'git', ['commit', '-qm', 'declare project commands'])
  git(f.root, 'git', ['push', '--quiet'])
  const spec = SPEC.replace(
    '\n## Out of scope',
    '\n- [ ] Command works — checked by command "printf criterion"\n\n## Out of scope',
  )
  expect(
    (
      await f.invoke([
        'policy',
        'grant',
        '--without-walls',
        '--until',
        'draft',
        '--preset',
        'overnight',
      ])
    ).code,
  ).toBe(0)
  const planned = await f.invoke(idea, { WHOLELOOP_TEST_RUN_SPEC: spec })
  expect(planned.result.stop).toMatchObject({ reason: 'person' })
  const finished = await f.invoke(
    ['run', planned.result.slug, '--reply', 'I approve the spec as written.'],
    { WHOLELOOP_TEST_RUN_SPEC: spec },
  )
  expect(finished.code, JSON.stringify(finished.result)).toBe(0)
  expect(finished.result.endpoint).toBe('draft')
  const calls = readFileSync(audit, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { command: string; worktree: string; cwd: string })
  expect(calls.map(({ command }) => command)).toEqual([
    'printf setup',
    'npm run test',
    'printf format',
    'npm run test',
    'printf criterion',
    'printf setup',
    'npm run test',
  ])
  const work = calls[0]?.worktree
  expect(work).not.toBe(f.root)
  expect(calls.slice(0, 5).every((call) => call.worktree === work && call.cwd === work)).toBe(true)
  expect(calls.slice(5).every((call) => call.cwd === work)).toBe(true)
  expect(calls[5]?.worktree).toBe(calls[6]?.worktree)
  expect(calls[5]?.worktree).not.toBe(work)
  expect(readFileSync(f.log, 'utf8')).toContain('Complete this build only')
  expect(readFileSync(f.gh.log, 'utf8')).toContain('["pr","create"')
  const state = findRun(f.store, f.root, planned.result.slug)
  expect(state?.lastCheck?.checks).toEqual([{ name: 'test', passed: true, location: wrapper }])
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body.match(/Checks ran in:/g)).toHaveLength(1)
  expect(body).toContain(`## Verification\n\nChecks ran in: ${wrapper}`)
  const doctor = await f.invoke(['doctor'])
  expect(doctor.result.findings).toContainEqual({
    name: 'run.project',
    ok: true,
    detail: `${wrapper} (repository)`,
  })
})
