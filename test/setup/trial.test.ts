// A trial has to say which step failed and why, and leave nothing behind, even half-way (#483).
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { contents } from '../helpers/own-folder.js'
import { run as sh, tempDir } from '../helpers/temp.js'
import { machine, project } from './fixture.js'

const settings = (more: Record<string, unknown>) => ({
  '.gitignore': '.env\n',
  '.wholeloop/config.json': JSON.stringify({ setup: 'none', ...more }),
})
const check = (command: string) => [{ name: 'test', command }]
const left = (repo: string) => [
  sh(repo, 'git', ['worktree', 'list', '--porcelain']),
  sh(repo, 'git', ['for-each-ref']),
  contents(repo),
]

it('proves that a build can work, and leaves nothing behind', async () => {
  const f = machine()
  const repo = project(settings({ setup: 'touch installed', checks: check('test -e installed') }))
  // The person's own changes are not part of what a build starts from.
  writeFileSync(join(repo, 'draft.txt'), 'half-way\n')
  const before = left(repo)
  const temporary = tempDir()
  const { code, out } = await f.call(repo, ['--try'], { TMPDIR: temporary })
  expect(code, out).toBe(0)
  expect(out).toMatch(
    /✓ setup {2}touch installed {2}[\d.]+s\n✓ test {2}test -e installed {2}[\d.]+s/,
  )
  expect(out).toContain('A build can work here.\nNext: /wl-plan <idea>')
  expect(left(repo)).toEqual(before)
  // With run.project bound, each line says where it ran.
  const bound = 'cd "$WHOLELOOP_WORKTREE" && sh -c "$WHOLELOOP_COMMAND"'
  const { run } = await import('../../src/cli/run.js')
  expect(await run(['config', 'bind', 'run.project', 'command', bound, '--user'], f.io(repo))).toBe(
    0,
  )
  const elsewhere = await f.call(repo, ['--try'])
  expect(elsewhere.out).toMatch(
    /✓ setup {2}touch installed {2}[\d.]+s {2}in cd "\$WHOLELOOP_WORKTREE/,
  )
  expect(elsewhere.out).toMatch(/✓ test {2}.+s {2}in cd /)
  const status = f.io(repo)
  await run(['status', '--json'], status)
  expect(JSON.parse(status.stdout.join(''))).toMatchObject({ runs: [] })
})

it.each([
  [
    'a setup that fails',
    { setup: 'echo "No package here." && exit 4', checks: check('true') },
    { setup: { passed: false, output: ['No package here.'] }, checks: [] },
    'wl config set setup',
  ],
  [
    'a check that fails',
    { checks: check('echo "1 test failed" && exit 1') },
    { setup: null, checks: [{ name: 'test', passed: false }], missing: [] },
    'fix main first',
  ],
  [
    'a file that Git ignores',
    { checks: check('cat .env') },
    { checks: [{ name: 'test', passed: false }], missing: ['.env'] },
    'links=.env, then wl setup --try',
  ],
])('tells %s apart, with what usually solves it', async (_name, config, expected, next) => {
  const f = machine()
  const repo = project(settings(config))
  writeFileSync(join(repo, '.env'), 'TOKEN=fixture\n')
  const before = left(repo)
  const { code, out } = await f.call(repo, ['--try', '--json'])
  expect(code).toBe(1)
  const trial = JSON.parse(out)
  expect(trial).toMatchObject({ passed: false, base: 'main', ...expected })
  expect(trial.next).toContain(next)
  expect(left(repo)).toEqual(before)
  if (!trial.missing.length) return
  // The command that it prints is the one that solves it.
  const applied = await f.call(repo, trial.next.split(', then')[0].split(' ').slice(2))
  expect(applied.code, applied.err).toBe(0)
  expect(await f.call(repo, ['--try'])).toMatchObject({
    code: 0,
    out: expect.stringContaining('Linked .env.'),
  })
})

it('removes its worktree when it is interrupted, and ends what it started', async () => {
  const f = machine()
  const marker = join(tempDir(), 'started')
  const repo = project(settings({ checks: check(`echo $$ > ${marker} && sleep 30`) }))
  const before = left(repo)
  const temporary = tempDir()
  const child = spawn(process.execPath, [resolve('dist/wl.mjs'), 'setup', '--try'], {
    cwd: repo,
    env: { ...f.env, TMPDIR: temporary },
  })
  let err = ''
  child.stderr.on('data', (chunk) => {
    err += chunk
  })
  const ended = once(child, 'close')
  while (!existsSync(marker)) await new Promise((done) => setTimeout(done, 20))
  child.kill('SIGINT')
  expect((await ended)[0]).toBe(1)
  expect(err).toContain('Interrupted. The worktree of the trial was removed.')
  expect(left(repo)).toEqual(before)
  expect(readdirSync(temporary)).toEqual([])
})
