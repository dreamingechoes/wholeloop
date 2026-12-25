// The rule decides what ships, so a change in it has to be seen (#584).
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { conditions, type Run, ships, totals } from '../../measure/guides/rule.js'
import { hiddenChecks } from '../../measure/guides/run.js'

const run = (more: Partial<Run> = {}): Run => ({
  ...{ task: 'long-list', guide: 'short', size: 'small', model: 'local/small', attempt: 1 },
  ...{ finished: true, stop: 'built', passed: 3, checks: 4, failed: [], serious: 0, findings: 1 },
  ...{ input: 1000, output: 100, seconds: 10 },
  ...more,
})
const decided = (name: 'short' | 'detailed', own: Partial<Run>, standard: Partial<Run> = {}) =>
  ships(conditions(name, totals([run(own)]), totals([run(standard)])))

describe('a guide ships', () => {
  it.each<[string, 'short' | 'detailed', Partial<Run>, Partial<Run>, boolean]>([
    ['short with less to read', 'short', { input: 900 }, {}, true],
    ['short with the same to read', 'short', {}, {}, false],
    [
      'short that reads more and finishes more',
      'short',
      { input: 2000 },
      { finished: false },
      true,
    ],
    ['short that finishes less', 'short', { input: 900, finished: false }, {}, false],
    ['short with a hidden check less', 'short', { input: 900, passed: 2 }, {}, false],
    ['short with a serious finding more', 'short', { input: 900, serious: 1 }, {}, false],
    ['short without a review', 'short', { input: 900, serious: null }, {}, false],
    ['short whose tokens are unknown', 'short', { input: null }, {}, false],
    ['detailed with a hidden check more', 'detailed', { passed: 4, output: 125 }, {}, true],
    ['detailed with a finding less', 'detailed', { findings: 0 }, {}, true],
    ['detailed with the same result', 'detailed', {}, {}, false],
    ['detailed that writes too much', 'detailed', { passed: 4, output: 126 }, {}, false],
    ['detailed that finishes less', 'detailed', { passed: 4, finished: false }, {}, false],
  ])('%s', (_, name, own, standard, expected) => {
    expect(decided(name, own, standard)).toBe(expected)
  })

  it('never with a run that is missing', () => {
    const own = totals([run({ input: 1 })])
    expect(ships(conditions('short', own, totals([run(), run()])))).toBe(false)
    expect(ships(conditions('short', totals([]), totals([])))).toBe(false)
  })
})

it('has projects whose own tests pass before the change', () => {
  for (const task of ['shared-rule', 'long-list', 'error-cases', 'own-conventions']) {
    const { NODE_TEST_CONTEXT: _, ...env } = process.env
    const { status, stdout } = spawnSync(process.execPath, ['--test'], {
      cwd: `measure/guides/tasks/${task}/project`,
      encoding: 'utf8',
      env,
    })
    expect(status, stdout).toBe(0)
  }
})

it('fails the hidden checks of a project where nothing changed', () => {
  for (const [task, checks] of [
    ['shared-rule', 4],
    ['long-list', 4],
    ['error-cases', 6],
    ['own-conventions', 4],
  ] as const) {
    const found = hiddenChecks(task, resolve('measure/guides/tasks', task, 'project'))
    expect(found, task).toMatchObject({ passed: 0, checks })
  }
})
