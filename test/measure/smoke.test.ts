// The smoke harness can run its whole fixture in the gate without spending any client quota.
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { standaloneRun } from '../../measure/smoke/autonomy.js'
import { prepareFixture } from '../../measure/smoke/fixture.js'
import type { Step } from '../../measure/smoke/run.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { run, tempDir, tempRepo } from '../helpers/temp.js'

const script = ['scripts/smoke.mjs', '--client', 'opencode']

it('refuses before starting a client unless quota use is confirmed', () => {
  const out = tempDir()
  const result = spawnSync(process.execPath, [...script, '--out', out], { encoding: 'utf8' })
  expect(result.status).toBe(3)
  expect(result.stderr).toContain('it spends client quota')
  expect(existsSync(join(out, 'smoke.md'))).toBe(false)
  expect(readFileSync('scripts/check.mjs', 'utf8')).not.toContain('smoke.mjs')
})

it('drives a fixture client with a local origin, isolated store and recorded scripted replies', () => {
  const bin = tempDir()
  const out = tempDir()
  const audit = join(out, 'fixture.json')
  const personal = tempDir()
  const unrelated = tempRepo()
  const database = join(personal, 'records.db')
  const client = join(bin, 'opencode')
  copyFileSync('test/fixtures/smoke/opencode.mjs', client)
  chmodSync(client, 0o755)
  const result = spawnSync(
    process.execPath,
    [...script, '--model', 'test-model', '--confirm', '--out', out],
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
  expect(result.status, `${result.stderr}\n${report}`).toBe(0)
  expect(report).toContain('Final phase: learned.')
  expect(report).toContain('Chaining: spec approval led straight to the build.')
  expect(report).toContain('Stopped at released. Release waits for the observation window.')
  expect(report).toContain('The answers, review and merge were scripted')
  expect(report).toContain('git status (permission refused)\n- wl plan start')
  expect(report).toContain('Cost from `wl cost`')
  expect(report).toContain("Model: test-model. Client store: person's configured store.")
  expect(report).toContain('The approved plan has no rollout.')
  expect(report).toContain('Next: read the rollout section of the approved plan.')
  expect(report).toContain('### Rehearse Success')
  expect(report).toContain('Preview rehearsal: not applicable.')
  expect(existsSync(join(personal, 'runs'))).toBe(false)
  expect(existsSync(join(unrelated, '.wholeloop', 'config.json'))).toBe(false)
  const { project, store, remote, database: usedDatabase } = JSON.parse(readFileSync(audit, 'utf8'))
  expect(usedDatabase).toBe(database)
  expect(existsSync(join(project, '..', 'opencode.db'))).toBe(false)
  const state = findRun(store, project, 'collapse-repeated-spaces-in-titles')
  const events = readRun(store, state?.id ?? '')
  expect(events).toContainEqual(expect.objectContaining({ type: 'plan.approved', heard: 'yes' }))
  expect(events).toContainEqual(expect.objectContaining({ type: 'learn.recorded', heard: 'yes' }))
  expect(events).toContainEqual(expect.objectContaining({ type: 'success.rehearsed' }))
  expect(run(project, 'git', ['remote', 'get-url', 'origin'])).toBe(remote)
  expect(run(remote, 'git', ['rev-parse', 'main'])).toBe(state?.merge?.commit)
  expect(run(project, 'git', ['rev-parse', 'HEAD'])).toBe(state?.merge?.commit)
  expect(report).toContain('Initiative smoke run')
  expect(report).toContain('Verified branch team/tidy-title-spaces against the contribution guide.')
  expect(report).toContain('Verified branch team/add-title-label against the contribution guide.')
  expect(report).toContain('the last slice led to rollout')
  const initiative = JSON.parse(readFileSync(`${audit}.initiative`, 'utf8'))
  const last = findRun(initiative.store, initiative.project, 'add-title-label')
  expect(last).toMatchObject({ phase: 'learned', learned: null })
  const rolledOut = findRun(initiative.store, initiative.project, 'improve-task-titles')
  expect(rolledOut).toMatchObject({
    learned: { decision: 'keep' },
    rollout: { steps: [{ exposure: { percent: 100, evidence: 'observed' } }] },
  })
}, 35_000)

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
})

it('drives the standalone policy scenario through the shared native turns', async () => {
  const bin = tempDir()
  const client = join(bin, 'opencode')
  copyFileSync('test/fixtures/run/opencode.mjs', client)
  chmodSync(client, 0o755)
  const fixture = prepareFixture(process.cwd(), tempDir(), 'opencode')
  fixture.env.PATH = `${bin}${delimiter}${fixture.env.PATH}`
  fixture.env.WL_TEST_RUN_LOG = join(bin, 'turns')
  const steps: Step[] = []
  await standaloneRun(fixture, 'opencode', 'fixture/local', steps)
  expect(
    existsSync(join(fixture.env.OPENCODE_CONFIG_DIR ?? '', 'skills', 'wl-build', 'SKILL.md')),
  ).toBe(true)
  expect(existsSync(join(fixture.project, '.opencode', 'skills'))).toBe(false)
  expect(fixture.status()?.headless?.stop).toMatchObject({ reason: 'endpoint' })
  expect(fixture.pullRequest().isDraft).toBe(true)
  expect(steps[0]?.phase).toBe('draft')
})
