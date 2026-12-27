// A copied command that says where it acts must refuse before it does anything else (#687).
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { shownPath } from '../../src/shared/aimed.js'
import { HEADLESS } from '../../src/shared/headless.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const wl = async (args: string[], env: NodeJS.ProcessEnv = {}, cwd = tempDir()) => {
  const io = memoryIo(cwd, { WHOLELOOP_HOME: tempDir(), ...env })
  return { code: await run(args, io), out: io.stdout.join('\n'), err: io.stderr.join('\n') }
}

describe('wl --in and --seen', () => {
  it.each([
    [['--in'], 2, '--in needs a value.'],
    [['--in', '/nowhere/orders', 'status'], 3, 'There is no folder /nowhere/orders'],
    [['--seen', 'yesterday', 'status'], 2, '--seen takes what wl view wrote.'],
    [['--seen', 'trim-names-a1b2c3:4', 'status'], 3, 'There is no record of trim-names here'],
    [['--in', '/', '--seen', 'trim-names-a1b2c3:4', 'drop'], 3, 'nothing was done'],
  ])('refuse %j', async (args, code, text) => {
    const refused = await wl(args)
    expect(refused).toMatchObject({ code, out: '' })
    expect(refused.err).toContain(text)
  })

  it('refuse as one object with --json', async () => {
    const { code, out } = await wl(['--in', '/nowhere/orders', 'status', '--json'])
    expect(code).toBe(3)
    expect(JSON.parse(out)).toMatchObject({ schema: 'wholeloop/error@1', code: 3 })
  })

  it('are not for a turn that wl started, which has one change', async () => {
    const { code, err } = await wl(['--in', '/', 'status'], { [HEADLESS]: 'run' })
    expect(code).toBe(3)
    expect(err).toContain('works only on its own change')
  })

  it('run the command in that folder, also one that no shell expanded', async () => {
    const HOME = tempDir()
    const repo = tempRepo()
    mkdirSync(join(HOME, 'my work'))
    expect((await wl(['--in', repo, 'status'])).code).toBe(0)
    expect((await wl(['--in', '~/my work', '--version'], { HOME })).code).toBe(0)
  })
})

it.each([
  ['/home/ada', '~'],
  ['/home/ada/work/orders', '~/work/orders'],
  ['/home/ada/my work', "~/'my work'"],
  ['/home/adam/orders', '/home/adam/orders'],
  ["/srv/it's", "'/srv/it'\\''s'"],
])('writes %j for a shell', (path, shown) => {
  expect(shownPath(path, { HOME: '/home/ada' })).toBe(shown)
})
