// The smoke harness can run its whole fixture in the gate without spending any client quota.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { run } from '../helpers/temp.js'
import { runFlow, timeout } from './smoke-loop-fixture.js'

it(
  'drives a fixture client with a local origin, isolated store and recorded scripted replies',
  () => {
    const { result, report, audit, personal, unrelated, database } = runFlow('change')
    expect(result.status, `${result.stderr}\n${report}`).toBe(0)
    expect(report).toContain('Final phase: learned.')
    expect(report).toContain('Chaining: spec approval led straight to the build.')
    expect(report).toContain('Stopped at released. Release waits for the observation window.')
    expect(report).toContain('The answers, review and merge were scripted')
    expect(report).toContain('git status (permission refused)\n- wl plan start')
    expect(report).toContain('Cost from `wl cost`')
    expect(report).toContain("Model: test-model. Client store: person's configured store.")
    expect(report).toContain('The approved plan has no rollout.')
    expect(report).toContain(
      'test "collapses repeated spaces" fails without the change, passes with it',
    )
    expect(report).toContain('Next: read the rollout section of the approved plan.')
    expect(report).toContain('### Rehearse Success')
    expect(report).not.toContain('Initiative smoke run')
    expect(existsSync(join(personal, 'runs'))).toBe(false)
    expect(existsSync(join(unrelated, '.wholeloop', 'config.json'))).toBe(false)
    const {
      project,
      store,
      remote,
      database: usedDatabase,
    } = JSON.parse(readFileSync(audit, 'utf8'))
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
  },
  timeout,
)
