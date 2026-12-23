// The initiative flow of the smoke harness, apart from the change so that both fit in their time.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { runFlow, timeout } from './smoke-loop-fixture.js'

it(
  'takes an initiative through its slices, its rollout and its decision',
  () => {
    const { result, report, audit, personal, unrelated } = runFlow('initiative')
    expect(result.status, `${result.stderr}\n${report}`).toBe(0)
    expect(report).toContain('Initiative smoke run')
    expect(report).toContain('Client: opencode (opencode fixture).')
    expect(report).toContain("Model: test-model. Client store: person's configured store.")
    expect(report).toContain('Final phase: learned.')
    expect(report).toContain('Preview rehearsal: not applicable.')
    expect(report).toContain('Cost from `wl cost`')
    expect(report).toContain(
      'Verified branch team/tidy-title-spaces against the contribution guide.',
    )
    expect(report).toContain('Verified branch team/add-title-label against the contribution guide.')
    expect(report).toContain('the last slice led to rollout')
    expect(report).not.toContain('Standalone smoke run')
    expect(existsSync(join(personal, 'runs'))).toBe(false)
    expect(existsSync(join(unrelated, '.wholeloop', 'config.json'))).toBe(false)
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
