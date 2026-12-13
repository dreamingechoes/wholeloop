// The smoke harness can run its whole fixture in the gate without spending any client quota.
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { run, tempDir } from '../helpers/temp.js'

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
  const client = join(bin, 'opencode')
  copyFileSync('test/fixtures/smoke/opencode.mjs', client)
  chmodSync(client, 0o755)
  const result = spawnSync(process.execPath, [...script, '--confirm', '--out', out], {
    encoding: 'utf8',
    env: {
      ...process.env,
      WHOLELOOP_HOME: personal,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      WL_SMOKE_TEST_TRACE: audit,
    },
  })
  const file = join(out, 'smoke.md')
  const report = existsSync(file) ? readFileSync(file, 'utf8') : ''
  expect(result.status, `${result.stderr}\n${report}`).toBe(0)
  expect(report).toContain('Final phase: learned.')
  expect(report).toContain('Chaining: spec approval led straight to the build.')
  expect(report).toContain('Stopped at released. Release waits for the observation window.')
  expect(report).toContain('The answers, review and merge were scripted')
  expect(report).toContain('git status (permission refused)\n- wl plan start')
  expect(report).toContain('Cost from `wl cost`')
  expect(existsSync(join(personal, 'runs'))).toBe(false)
  const { project, store, remote } = JSON.parse(readFileSync(audit, 'utf8'))
  const state = findRun(store, project, 'collapse-repeated-spaces-in-titles')
  const events = readRun(store, state?.id ?? '')
  expect(events).toContainEqual(expect.objectContaining({ type: 'plan.approved', heard: 'yes' }))
  expect(events).toContainEqual(expect.objectContaining({ type: 'learn.recorded', heard: 'yes' }))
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
