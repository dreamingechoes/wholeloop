import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { run as sh } from '../helpers/temp.js'

import { addSpecTest, approvedBuild, detectedBuild, fixed, SLUG } from './build-fixture.js'

describe('what wl build finish shows', () => {
  it('lists exactly what will be committed, new files included, after a rebase onto another branch', async () => {
    const { repo, io } = await approvedBuild()
    sh(repo, 'git', ['switch', '-qc', 'side'])
    writeFileSync(join(repo, 'other.txt'), 'unrelated\n')
    sh(repo, 'git', ['add', 'other.txt'])
    sh(repo, 'git', ['commit', '-qm', 'fix: an unrelated change'])
    const side = sh(repo, 'git', ['rev-parse', 'HEAD'])
    sh(repo, 'git', ['switch', '-q', 'main'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    writeFileSync(join(repo, 'notes.md'), 'new file\n')
    sh(repo, 'git', ['rebase', '-q', '--autostash', 'side'])
    expect(await run(['check', '--for', SLUG], io())).toBe(0)

    const out = io()
    expect(await run(['build', 'finish', SLUG], out)).toBe(0)
    const text = out.stdout.join('\n')
    for (const file of ['notes.md', 'titles.js', 'titles.test.js']) expect(text).toContain(file)
    expect(text).not.toContain('other.txt')
    expect(text).toContain(
      `Also on this branch, not made by wl:\n  ${side.slice(0, 7)} fix: an unrelated change`,
    )

    const json = io()
    await run(['build', 'finish', SLUG, '--json'], json)
    const payload = JSON.parse(json.stdout.join(''))
    expect(payload.files.map((file: { path: string }) => file.path)).toEqual([
      'notes.md',
      'titles.js',
      'titles.test.js',
    ])
    expect(payload.files[0]).toEqual({ path: 'notes.md', status: 'A', insertions: 1, deletions: 0 })
    expect(payload.otherCommits).toEqual([{ sha: side, subject: 'fix: an unrelated change' }])

    sh(repo, 'git', ['switch', '-q', 'main'])
    sh(repo, 'git', ['merge', '-q', '--ff-only', 'side'])
    sh(repo, 'git', ['switch', '-q', `feat/${SLUG}`])
    const moved = io()
    await run(['build', 'finish', SLUG], moved)
    expect(moved.stdout.join('\n')).not.toContain('Also on this branch')
  })

  it('does not count the commit that declared the checks as another commit', async () => {
    const { repo, io } = await detectedBuild()
    expect(await run(['config', 'add-check', 'test', 'node --test'], io())).toBe(0)
    expect(await run(['build', 'start', SLUG], io())).toBe(3)
    expect(await run(['build', 'start', SLUG, '--settings', 'commit'], io())).toBe(0)
    writeFileSync(join(repo, 'titles.js'), fixed)
    await run(['check', '--for', SLUG], io())
    const out = io()
    await run(['build', 'finish', SLUG], out)
    expect(out.stdout.join('\n')).not.toContain('Also on this branch')
    expect(out.stdout.join('\n')).not.toContain('config.json')
  })
})
