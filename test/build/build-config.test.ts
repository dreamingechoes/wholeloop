import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NO_CHECKS } from '../../src/check/command.js'
import { run } from '../../src/cli/run.js'
import { run as sh } from '../helpers/temp.js'

import { addSpecTest, detectedBuild, fixed, SLUG } from './build-fixture.js'

describe('declaring the checks before a build', () => {
  it('commits a lone config change on its own, keeping it out of the build commit', async () => {
    const { repo, io, state } = await detectedBuild()
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'fixture' }))
    sh(repo, 'git', ['commit', '-qam', 'drop scripts'])
    const missing = io()
    expect(await run(['build', 'start', SLUG], missing)).toBe(3)
    expect(missing.stderr.join('')).toBe(NO_CHECKS)

    expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0)
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    const out = io()
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], out)).toBe(0)
    const configCommit = sh(repo, 'git', ['rev-parse', 'HEAD'])
    expect(out.stdout.join('\n')).toContain(
      `Committed .wholeloop/config.json on its own as ${configCommit.slice(0, 7)}: chore(wholeloop): declare the checks for this project.`,
    )
    expect(sh(repo, 'git', ['log', '-1', '--format=%s'])).toBe(
      'chore(wholeloop): declare the checks for this project',
    )
    expect(sh(repo, 'git', ['show', '--name-only', '--format=', 'HEAD'])).toBe(
      '.wholeloop/config.json',
    )
    expect(state()?.base).toBe(sh(repo, 'git', ['rev-parse', 'main']))

    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    expect(sh(repo, 'git', ['show', '--name-only', '--format=', 'HEAD'])).toBe(
      'titles.js\ntitles.test.js',
    )
  })

  it('names the settings a config commit changes, and leaves the checks out of it (#247)', async () => {
    const { repo, io } = await detectedBuild()
    expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0)
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare checks'])
    expect(await run(['config', 'set', 'site', 'https://example.com'], io())).toBe(0)
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    const out = io()
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], out)).toBe(0)
    expect(sh(repo, 'git', ['log', '-1', '--format=%B'])).toBe(
      'chore(wholeloop): update the site setting\n\nSettings changed:\n\n- site: https://example.com',
    )
    expect(out.stdout.join('\n')).toContain(': chore(wholeloop): update the site setting.')
  })

  it('still refuses other uncommitted changes next to the config', async () => {
    const { repo, io } = await detectedBuild()
    expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0)
    writeFileSync(join(repo, 'scratch.txt'), 'x')
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    const out = io()
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], out)).toBe(3)
    expect(out.stderr.join('')).toContain('There are uncommitted changes.')
  })
})
