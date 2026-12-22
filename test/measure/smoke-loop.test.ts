// The smoke harness can run its whole fixture in the gate without spending any client quota.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { run, tempDir, tempRepo } from '../helpers/temp.js'

const script = ['scripts/smoke.mjs', '--client', 'opencode']
// Hosted runners take longer to launch the native fixture processes for both complete flows.
// The local gate still enforces the much tighter file budget.
const timeout = process.env.CI ? 90_000 : 35_000

it(
  'drives a fixture client with a local origin, isolated store and recorded scripted replies',
  () => {
    const bin = tempDir()
    const out = tempDir()
    const audit = join(out, 'fixture.json')
    const personal = tempDir()
    const unrelated = tempRepo()
    const database = join(personal, 'records.db')
    writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/smoke/opencode.mjs', 'utf8'))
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
    expect(report).toContain(
      'test "collapses repeated spaces" fails without the change, passes with it',
    )
    expect(report).toContain('Next: read the rollout section of the approved plan.')
    expect(report).toContain('### Rehearse Success')
    expect(report).toContain('Preview rehearsal: not applicable.')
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
    expect(report).toContain('Initiative smoke run')
    expect(report).toContain(
      'Verified branch team/tidy-title-spaces against the contribution guide.',
    )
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
  },
  timeout,
)
