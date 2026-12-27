// A new build never adopts a branch it did not create (#68), and git failures end with a next
// step instead of an unexpected failure.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { asRefusal, CliError, EXIT } from '../../src/shared/errors.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const BRANCH = `fix/${SLUG}`

async function repository() {
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      worktrees: 'off',
      checks: [{ name: 'test', command: 'node titles.test.js' }],
    }),
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
  })
  const store = tempDir()
  const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store })
  const plan = async () => {
    rmSync(join(repo, '.wholeloop', 'work', SLUG), { recursive: true, force: true })
    expect(await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces'], io())).toBe(0)
    writeFileSync(specPath(repo, SLUG), SPEC)
    expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
    return findRun(store, repo, SLUG)
  }
  return { repo, store, io, plan }
}

const snapshot = (repo: string, store: string, id: string) => ({
  branch: sh(repo, 'git', ['branch', '--show-current']),
  branches: sh(repo, 'git', ['branch', '--list']),
  status: sh(repo, 'git', ['status', '--porcelain']),
  events: readFileSync(join(store, 'runs', id, 'events.jsonl'), 'utf8'),
})

describe('a branch an earlier run left behind', () => {
  it('is refused locally before any effect, naming the run that created it', async () => {
    const { repo, store, io, plan } = await repository()
    const first = await plan()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    sh(repo, 'git', ['switch', '-q', 'main'])
    const second = await plan()
    expect(second?.id).not.toBe(first?.id)
    const before = snapshot(repo, store, second?.id ?? '')
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      [
        `The branch ${BRANCH} already exists, from the earlier run ${first?.id}, and this build did not create it.`,
        `Next: ask the person to remove ${BRANCH} or keep it under another name, or to choose another branch pattern with wl config set branch "<pattern>", then run wl build start ${SLUG} again.`,
      ].join('\n'),
    )
    expect(snapshot(repo, store, second?.id ?? '')).toEqual(before)
  })

  it('is refused when it exists only on origin', async () => {
    const { repo, io, plan } = await repository()
    const remote = join(tempDir('wl-remote-'), 'origin.git')
    mkdirSync(remote)
    sh(remote, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
    sh(repo, 'git', ['remote', 'add', 'origin', remote])
    sh(repo, 'git', ['push', '-q', 'origin', `main:${BRANCH}`])
    sh(repo, 'git', ['fetch', '-q', 'origin'])
    await plan()
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toMatch(
      new RegExp(
        `^The branch ${BRANCH} already exists on origin, and this build did not create it\\.`,
      ),
    )
    expect(sh(repo, 'git', ['branch', '--list', BRANCH])).toBe('')
  })

  it('still lets a build resume on the branch it created', async () => {
    const { repo, io, plan } = await repository()
    await plan()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    sh(repo, 'git', ['switch', '-q', 'main'])
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(`Resumed ${SLUG} on ${BRANCH}.`)
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(BRANCH)
  })
})

describe('git failing while wl acts', () => {
  it('ends wl build start with the failure and a next step', async () => {
    const { repo, io, plan } = await repository()
    await plan()
    // Another git process holding the new branch's ref makes creating it fail.
    mkdirSync(join(repo, '.git', 'refs', 'heads', 'fix'), { recursive: true })
    writeFileSync(join(repo, '.git', 'refs', 'heads', `${BRANCH}.lock`), '')
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    const lines = out.stderr.join('').split('\n')
    expect(lines[0]).toMatch(/^A command wl ran failed: .*\.lock/)
    expect(lines.at(-1)).toBe(
      `Next: ask the person to look at the repository's state, then run wl build start ${SLUG} again.`,
    )
  })

  it.each([
    [
      'a command with stderr',
      { stderr: 'warning: x\nfatal: refusing to merge' },
      'fatal: refusing to merge',
    ],
    ['an error without stderr', new Error('spawn git ENOENT\nmore'), 'spawn git ENOENT'],
  ])('turns %s into a refusal', (_name, error, message) => {
    const refusal = asRefusal(error, 'run it again')
    expect(refusal).toBeInstanceOf(CliError)
    expect(refusal.code).toBe(EXIT.refused)
    expect(refusal.message).toBe(`A command wl ran failed: ${message}`)
    expect(refusal.next).toBe('run it again')
  })

  it('keeps a refusal as it is', () => {
    const refusal = new CliError('No work.', EXIT.refused, 'wl status')
    expect(asRefusal(refusal, 'other')).toBe(refusal)
  })
})
