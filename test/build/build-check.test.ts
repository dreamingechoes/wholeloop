import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { workingTree } from '../../src/build/tree.js'
import { run } from '../../src/cli/run.js'
import { IN_CHECKOUT, run as sh, tempRepo } from '../helpers/temp.js'

import { addSpecTest, approvedBuild, SLUG } from './build-fixture.js'

describe('wl check --for', () => {
  it('records attempts and enforces the limit in the core', async () => {
    const { repo, io, state } = await approvedBuild()
    await run(['build', 'start', SLUG, '--limit', '2'], io())
    addSpecTest(repo)
    expect(await run(['check', '--for', SLUG], io())).toBe(1)
    const second = io()
    expect(await run(['check', '--for', SLUG], second)).toBe(1)
    expect(second.stdout.join('\n')).toContain('Attempt 2 of 2.')
    expect(state()?.phase).toBe('blocked')
    const refused = io()
    expect(await run(['check', '--for', SLUG], refused)).toBe(3)
    expect(refused.stderr.join('')).toContain('Attempt limit (2) reached')
    const status = io()
    await run(['status'], status)
    expect(status.stdout.join('')).toContain('blocked')
    expect(await run(['build', 'start', SLUG, '--limit', '3'], io())).toBe(0)
    expect(state()?.phase).toBe('building')
    expect(await run(['check', '--for', SLUG], io())).toBe(1)
  })

  it('refuses before a build starts and away from the build branch', async () => {
    const { repo, io } = await approvedBuild()
    expect(await run(['check', '--for', SLUG], io())).toBe(3)
    await run(['build', 'start', SLUG], io())
    sh(repo, 'git', ['switch', '-q', 'main'])
    const out = io()
    expect(await run(['check', '--for', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `${SLUG} is built on feat/${SLUG}, not on the current branch.\nNext: wl build start ${SLUG}`,
    )
  })
})

describe('working tree fingerprint', () => {
  it('changes on tracked edits and new files, and ignores ignored files', () => {
    const repo = tempRepo({
      ...IN_CHECKOUT,
      'a.txt': 'a\n',
      '.gitignore': 'ignored.log\n',
    })
    const clean = workingTree(repo)
    writeFileSync(join(repo, 'ignored.log'), 'noise')
    expect(workingTree(repo)).toBe(clean)
    writeFileSync(join(repo, 'new.txt'), 'new')
    const withNew = workingTree(repo)
    expect(withNew).not.toBe(clean)
    writeFileSync(join(repo, 'a.txt'), 'changed\n')
    expect(workingTree(repo)).not.toBe(withNew)
    expect(sh(repo, 'git', ['status', '--porcelain'])).toContain('?? new.txt')
  })
})
