import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/workspace/paths.js'
import type { memoryIo } from '../helpers/io.js'
import { run as sh, tempDir } from '../helpers/temp.js'

import { addSpecTest, approvedBuild, SLUG, spec } from './build-fixture.js'

describe('checking the base', () => {
  const planAnother = async (repo: string, io: () => ReturnType<typeof memoryIo>) => {
    const other = 'tidy-titles'
    await run(['plan', 'start', 'tidy-titles', 'Tidy titles'], io())
    writeFileSync(specPath(repo, other), spec.replaceAll(SLUG, other))
    expect(await run(['plan', 'approve', other], io())).toBe(0)
    return other
  }

  it('refuses a failing base before creating anything, without spending an attempt', async () => {
    const { repo, io, state } = await approvedBuild()
    addSpecTest(repo)
    sh(repo, 'git', ['commit', '-qam', 'a test that fails on the base'])
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    const message = out.stderr.join('\n')
    expect(message).toMatch(/^The base already fails its checks, before any change:\n✗ test/)
    expect(message).toContain('collapses spaces')
    expect(message).toContain(
      `Options:\n- Fix the base first, in its own change, then run wl build start ${SLUG} again.`,
    )
    expect(sh(repo, 'git', ['branch', '--list', `feat/${SLUG}`])).toBe('')
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe('main')
    expect(state()).toMatchObject({
      phase: 'approved',
      attempts: 0,
      baseline: {
        passed: false,
        checks: [{ name: 'test', command: 'node titles.test.js', passed: false }],
      },
    })
    const plan = io()
    await run(['plan', 'start', 'another-idea', 'Another idea'], plan)
    expect(plan.stdout.join('\n')).toMatch(
      /Base: failing \(test\), checked \d{4}-\d\d-\d\d \d\d:\d\d UTC\./,
    )
  })

  it('records a passing base, then reuses it for the same tree and checks', async () => {
    const count = join(tempDir(), 'count')
    const { repo, io, state } = await approvedBuild()
    writeFileSync(
      join(repo, '.wholeloop', 'config.json'),
      JSON.stringify({
        checks: [{ name: 'test', command: `echo run >> ${count} && node --test` }],
      }),
    )
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare checks'])
    const runs = () => readFileSync(count, 'utf8').trim().split('\n').length

    const first = io()
    expect(await run(['build', 'start', SLUG], first)).toBe(0)
    expect(first.stdout.join('\n')).toContain('Base: all checks pass.')
    expect(state()).toMatchObject({ attempts: 0, baseline: { passed: true } })
    expect(runs()).toBe(1)

    sh(repo, 'git', ['switch', '-q', 'main'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    expect(runs()).toBe(1)

    sh(repo, 'git', ['switch', '-q', 'main'])
    const plan = io()
    const other = await planAnother(repo, () => plan)
    expect(plan.stdout.join('\n')).toMatch(/Base: all checks pass \(checked .+ UTC\)\./)
    const reused = io()
    expect(await run(['build', 'start', other], reused)).toBe(0)
    expect(reused.stdout.join('\n')).toMatch(/Base: all checks pass \(checked .+ UTC\)\./)
    expect(runs()).toBe(1)
  })

  it('runs the base again with --recheck-base', async () => {
    const count = join(tempDir(), 'count')
    const { repo, io } = await approvedBuild()
    writeFileSync(
      join(repo, '.wholeloop', 'config.json'),
      JSON.stringify({
        checks: [{ name: 'test', command: `echo run >> ${count} && node --test` }],
      }),
    )
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare checks'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    sh(repo, 'git', ['switch', '-q', 'main'])
    const other = await planAnother(repo, io)
    expect(await run(['build', 'start', other, '--recheck-base'], io())).toBe(0)
    expect(readFileSync(count, 'utf8').trim().split('\n')).toHaveLength(2)
  })
})
