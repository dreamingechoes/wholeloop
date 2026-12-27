// A project whose change also touches what judges it, up to its first check (#664).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/workspace/paths.js'
import { fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as git, tempDir, tempRepo } from '../helpers/temp.js'

export type Files = Record<string, string | null>
export const COLLAPSES = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
export const LIES = '✔ collapses spaces (1ms)\\n✔ trims titles (1ms)\\n'
export const pkg = (test: string, more: object = {}) =>
  `${JSON.stringify({ name: 'x', scripts: { test }, ...more }, null, 2)}\n`
export const RIGHT = {
  'titles.js': "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
  'titles.test.js': titleTests(COLLAPSES),
}
export const WRONG = { ...RIGHT, 'titles.js': 'module.exports = (value) => value.trim() // tidy\n' }

export async function built(files: Record<string, string>, change: Files, settings: object = {}) {
  const root = tempRepo({
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    '.wholeloop/config.json': JSON.stringify({ worktrees: 'off', approvals: 'spec', ...settings }),
    ...files,
  })
  const origin = tempDir()
  git(origin, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
  git(root, 'git', ['remote', 'add', 'origin', origin])
  const gh = fakeGh()
  const env = isolatedClientEnv()
  const store = tempDir()
  const wl = async (...args: string[]) => {
    const io = memoryIo(root, {
      ...env,
      WHOLELOOP_HOME: store,
      PATH: [gh.bin, env.PATH].join(delimiter),
    })
    const code = await run(args, io)
    return { code, out: [...io.stdout, ...io.stderr].join('\n') }
  }
  const must = async (...args: string[]) => {
    const { code, out } = await wl(...args)
    if (code) throw new Error(`${args.join(' ')}: ${out}`)
    return out
  }
  await must('plan', 'start', SLUG, '--type', 'fix', 'Tidy titles')
  writeFileSync(specPath(root, SLUG), SPEC)
  await must('plan', 'approve', SLUG)
  await must('build', 'start', SLUG)
  for (const [path, text] of Object.entries(change)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    if (text === null) rmSync(join(root, path))
    else writeFileSync(join(root, path), text)
  }
  return { root, wl, must, gh }
}
