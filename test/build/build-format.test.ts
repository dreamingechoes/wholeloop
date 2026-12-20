import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { run as sh } from '../helpers/temp.js'

import { addSpecTest, approvedBuild, fixed, SLUG } from './build-fixture.js'

describe('formatting before the checks (#259)', () => {
  it('runs the format command, reports what it changed, and checks the formatted tree', async () => {
    const { repo, io } = await approvedBuild()
    expect(
      await run(
        [
          'config',
          'set',
          'format',
          `node -e "require('fs').writeFileSync('titles.js', process.argv[1])" "${fixed.trim()}"`,
        ],
        io(),
      ),
    ).toBe(0)
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare format'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    addSpecTest(repo)
    const out = io()
    expect(await run(['check', '--for', SLUG], out)).toBe(0)
    expect(out.stdout.join('\n')).toMatch(/^Format: node -e .* changed titles\.js\.$/m)
    const again = io()
    expect(await run(['check', '--for', SLUG, '--json'], again)).toBe(0)
    expect(JSON.parse(again.stdout.join('')).format).toMatchObject({ exitCode: 0, changed: [] })
  })

  it('goes on with the checks when the format command fails', async () => {
    const { repo, io } = await approvedBuild()
    expect(await run(['config', 'set', 'format', 'exit 4'], io())).toBe(0)
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'declare format'])
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    const out = io()
    expect(await run(['check', '--for', SLUG], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      'Format: exit 4 exited 4; the checks ran on the files as they are.',
    )
  })
})
