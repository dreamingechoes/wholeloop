import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/workspace/paths.js'
import { run as sh } from '../helpers/temp.js'

import { approvedBuild, prepareApprovedBuild, SLUG } from './build-fixture.js'

describe('wl build start', () => {
  it('refuses a spec that is not approved', async () => {
    const { io } = await prepareApprovedBuild({ approve: false })
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `${SLUG} is not approved yet.\nNext: ask the person to approve the spec, then run wl plan approve ${SLUG}.`,
    )
  })

  it('refuses a spec edited after approval', async () => {
    const { repo, io } = await approvedBuild()
    appendFileSync(specPath(repo, SLUG), '\nOne more thought.\n')
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toContain('changed after approval')
  })

  it('refuses uncommitted changes and a branch other than the default', async () => {
    const { repo, io } = await approvedBuild()
    writeFileSync(join(repo, 'scratch.txt'), 'x')
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    sh(repo, 'git', ['add', 'scratch.txt'])
    sh(repo, 'git', ['commit', '-qm', 'scratch'])
    sh(repo, 'git', ['switch', '-qc', 'elsewhere'])
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `A build starts from main or resumes on feat/${SLUG}, and the current branch is neither.\nNext: ask the person to switch to main.`,
    )
  })

  it('creates the branch, records build.started once, and resumes', async () => {
    const { repo, io, state } = await approvedBuild()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(`feat/${SLUG}`)
    expect(state()).toMatchObject({ phase: 'building', branch: `feat/${SLUG}`, limit: 3 })
    const again = io()
    expect(await run(['build', 'start', SLUG], again)).toBe(0)
    expect(again.stdout.join('')).toContain(`Resumed ${SLUG}`)
    sh(repo, 'git', ['switch', '-q', 'main'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(`feat/${SLUG}`)
  })
})
