// The person chooses the fate of settings before the build can stage or commit them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as git, tempDir, tempRepo } from '../helpers/temp.js'

it.each(['commit', 'use', 'leave'] as const)(
  'records and follows the settings choice %s',
  async (choice) => {
    const config = { worktrees: 'off', checks: [{ name: 'test', command: 'node titles.test.js' }] }
    const repo = tempRepo({
      '.wholeloop/config.json': JSON.stringify(config),
      'package.json': '{"scripts":{"test":"node titles.test.js"}}',
      'titles.js': 'module.exports = value => value.trim()\n',
      'titles.test.js': titleTests(),
    })
    const remote = tempDir()
    git(remote, 'git', ['init', '--bare', '--quiet', '--initial-branch=main'])
    git(repo, 'git', ['remote', 'add', 'origin', remote])
    git(repo, 'git', ['push', '-u', 'origin', 'main'])
    const gh = fakeGh()
    const store = tempDir()
    const env = {
      ...isolatedClientEnv(),
      WHOLELOOP_HOME: store,
      PATH: `${gh.bin}${delimiter}${process.env.PATH}`,
    }
    const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
      const out = memoryIo(repo, { ...env, ...extra })
      return { code: await run(args, out), out: out.stdout.join('\n'), err: out.stderr.join('\n') }
    }
    expect((await invoke(['plan', 'start', SLUG, 'Trim titles'])).code).toBe(0)
    writeFileSync(specPath(repo, SLUG), SPEC)
    expect((await invoke(['plan', 'approve', SLUG])).code).toBe(0)
    expect(
      (await invoke(['config', 'bind', 'flag.new-checkout', 'person', 'dashboard'])).code,
    ).toBe(0)
    const pending = readFileSync(join(repo, '.wholeloop/config.json'), 'utf8')
    const head = git(repo, 'git', ['rev-parse', 'HEAD'])
    const start = ['build', 'start', SLUG]
    const stopped = await invoke(start)
    expect(stopped.code).toBe(3)
    expect(stopped.err).toContain('flag.new-checkout')
    expect(stopped.err).toContain('--settings <commit|use|leave>')
    expect(git(repo, 'git', ['rev-parse', 'HEAD'])).toBe(head)
    const home = tempDir()
    mkdirSync(join(home, 'projects', 'example'), { recursive: true })
    const session = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'settings-reply' }
    const file = join(home, 'projects', 'example', 'settings-reply.jsonl')
    writeFileSync(
      file,
      JSON.stringify({
        type: 'user',
        timestamp: '2020-01-01T00:00:00Z',
        message: { content: 'Start it.' },
      }) + '\n',
    )
    expect((await invoke([...start, '--settings', choice], session)).code).toBe(3)
    writeFileSync(
      file,
      JSON.stringify({
        type: 'user',
        timestamp: new Date(Date.now() + 1).toISOString(),
        message: { content: `Choose ${choice}.` },
      }) + '\n',
    )
    const started = await invoke([...start, '--settings', choice], session)
    expect(started.code, started.err).toBe(0)
    const state = findRun(store, repo, SLUG)
    expect(state?.settingsDecision?.choice).toBe(choice)
    expect(readRun(store, state?.id ?? '')).toContainEqual(
      expect.objectContaining({ type: 'build.settings-decided', heard: 'yes' }),
    )
    const work = state?.worktree ? join(repo, state.worktree) : repo
    expect(readFileSync(join(work, '.wholeloop/config.json'), 'utf8')).toBe(
      choice === 'leave' ? JSON.stringify(config) : pending,
    )
    writeFileSync(
      join(work, 'titles.js'),
      "module.exports = value => value.trim().replace(/ +/g, ' ')\n",
    )
    writeFileSync(
      join(work, 'titles.test.js'),
      titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
    )
    expect((await invoke(['check', '--for', SLUG])).code).toBe(0)
    const committed = await invoke([
      'build',
      'commit',
      SLUG,
      '--message',
      'fix(titles): collapse spaces',
    ])
    expect(committed.code, committed.err).toBe(0)
    expect(
      git(work, 'git', ['show', 'HEAD:.wholeloop/config.json']).includes('flag.new-checkout'),
    ).toBe(choice === 'commit')
    expect(readFileSync(join(repo, '.wholeloop/config.json'), 'utf8')).toBe(pending)
    const pr = await invoke(['pr', SLUG])
    expect(pr.code, pr.err).toBe(0)
    const body = readFileSync(join(gh.bin, 'body.md'), 'utf8')
    if (choice === 'commit')
      expect(body).toContain('adds the flag.new-checkout binding, committed apart')
    else expect(body).not.toContain('flag.new-checkout')
  },
)
