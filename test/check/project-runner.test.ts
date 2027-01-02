// The recipes must be executable declarations: fixtures test their boundary without Docker or SSH.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { projectRunner, runProjectCommand } from '../../src/integrations/project-runner.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

function fixture(files: Record<string, string> = {}) {
  const root = tempRepo(files)
  const store = tempDir()
  const bin = tempDir()
  const env = isolatedClientEnv()
  env.WHOLELOOP_HOME = store
  env.PATH = [bin, env.PATH].join(delimiter)
  const invoke = async (...args: string[]) => {
    const io = memoryIo(root, env)
    const code = await run([...args, '--json'], io)
    return { code, result: JSON.parse(io.stdout.join('')), err: io.stderr.join('\n') }
  }
  return { root, store, bin, env, invoke }
}

it('leaves checks local when only an unrelated binding is malformed', async () => {
  const f = fixture({
    '.wholeloop/config.json': JSON.stringify({
      checks: [{ name: 'test', command: 'true' }],
      bindings: { 'metric.invalid': { channel: 'bad' } },
    }),
  })
  const checked = await f.invoke('check')
  expect(checked.code).toBe(0)
  expect(checked.result.checks).toMatchObject([{ location: 'local' }])
})

it('proposes Docker without applying it and runs the generated container command', async () => {
  const f = fixture({
    '.wholeloop/config.json': JSON.stringify({ checks: [{ name: 'test', command: 'exit 125' }] }),
  })
  const log = join(f.bin, 'docker.jsonl')
  // The fake Docker observes CLI arguments and models the distinction between start and inspect.
  writeFileSync(
    join(f.bin, 'docker'),
    `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n')
if (args[0] === 'info') console.log(process.env.WHOLELOOP_TEST_DOCKER_ROOTLESS ? '[name=rootless]' : '[name=seccomp]')
if (args[0] === 'create') { if (process.env.WHOLELOOP_TEST_DOCKER_FAIL) { console.error('fixture image missing'); process.exit(1) } console.log('fixture-id') }
if (args[0] === 'logs') console.log('ready')
if (args[0] === 'start') process.exit(125)
if (args[0] === 'inspect') console.log('exited:125:')
`,
    { mode: 0o755 },
  )
  f.env.FIXTURE_CREDENTIAL = 'fixture-value'
  const before = readFileSync(join(f.root, '.wholeloop/config.json'), 'utf8')
  const detected = await f.invoke('config', 'detect')
  expect(detected.code).toBe(0)
  expect(detected.result.proposals).toContainEqual(
    expect.objectContaining({
      recipe: 'container-docker',
      unbound: ['run.project'],
      note: expect.stringContaining(
        'The setup of a build reaches only the addresses that you name',
      ),
    }),
  )
  expect(detected.result.recipeCatalog).toContainEqual(
    expect.objectContaining({ name: 'container-docker', valid: true, source: 'bundled' }),
  )
  expect(readFileSync(join(f.root, '.wholeloop/config.json'), 'utf8')).toBe(before)
  expect(existsSync(log)).toBe(false)
  expect(projectRunner(f.root, f.env).location).toBe('local')
  expect((await f.invoke('config', 'apply', 'container-docker')).code).toBe(3)
  const apply = ['config', 'apply', 'container-docker', '--value', 'hosts=none']
  expect((await f.invoke(...apply)).code).toBe(0)
  const runner = projectRunner(f.root, f.env)
  expect(runner.location).toBe('container-docker')
  const checked = await f.invoke('check')
  expect(checked.code).toBe(1)
  expect(checked.result.checks).toMatchObject([{ exitCode: 125, location: 'container-docker' }])
  const calls = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as string[])
  const created = () => calls().filter(([command]) => command === 'create')
  const user = ['--user', `${process.getuid?.()}:${process.getgid?.()}`]
  const turn = expect.stringMatching(/^wholeloop\.turn=wl-check-[0-9a-f]{12}$/)
  const sealed = ['--pull', 'never', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges']
  const limits = ['--memory', '4g', '--memory-swap', '4g', '--cpus', '2', '--pids-limit', '512']
  const [first = []] = created()
  expect(first.slice(0, -1)).toEqual([
    'create',
    ...user,
    // The marks of the container are those that the order to remove it looks for.
    ...['--label', 'wholeloop.run=', '--label', turn],
    ...sealed,
    ...['--network', 'none'],
    ...limits,
    ...['--env', 'HOME=/tmp/home'],
    ...['--mount', `type=bind,source=${f.root},target=/work`, '--workdir', '/work'],
    ...['node:22', 'sh', '-c'],
  ])
  expect(first.at(-1)?.split('\n').at(-1)).toBe('exit 125')
  expect(calls().at(-1)).toEqual(['rm', '-f', 'fixture-id'])
  expect(JSON.stringify(calls())).not.toContain('fixture-value')
  // The setup alone downloads something, so it alone has a way out, to the addresses that were given.
  const reach = ['--value', 'hosts=registry.npmjs.org', '--value', 'memory=8g']
  expect((await f.invoke('config', 'apply', 'container-docker', ...reach)).code).toBe(0)
  const open = projectRunner(f.root, f.env)
  const options = { cwd: f.root, env: f.env, timeoutMs: 120_000 }
  await runProjectCommand('npm ci', options, open, 'setup')
  const setup = created().at(-1) ?? []
  const network = setup[setup.indexOf('--network') + 1] ?? ''
  expect(network).toMatch(/^wl-/)
  expect(setup).toEqual(
    expect.arrayContaining([...user, ...sealed, 'HTTPS_PROXY=http://proxy:8080', '8g']),
  )
  expect(calls()).toContainEqual(
    expect.arrayContaining(['network', 'create', '--internal', network]),
  )
  const proxy = calls().find(([command]) => command === 'run')
  expect(proxy).toEqual(
    expect.arrayContaining([`${network}-proxy`, ...sealed, 'ALLOW=registry.npmjs.org']),
  )
  expect(calls()).toContainEqual(['network', 'rm', network])
  await runProjectCommand('npm test', options, open)
  expect(created().at(-1)).toEqual(expect.arrayContaining(['--network', 'none']))
  // Without root, the user of the container already is the person.
  const rootless = { ...f.env, WHOLELOOP_TEST_DOCKER_ROOTLESS: '1' }
  await runProjectCommand('npm ci', { ...options, env: rootless }, open, 'setup')
  expect(created().at(-1)).not.toContain('--user')
  // A repository can pass a selected variable by name, without exposing its value in argv.
  const source =
    runner.source?.replace('--network "$network"', '--network bridge --env FIXTURE_CREDENTIAL') ??
    ''
  expect((await f.invoke('config', 'bind', 'run.project', 'command', source)).code).toBe(0)
  expect((await f.invoke('check')).code).toBe(1)
  expect(created().at(-1)).toEqual(
    expect.arrayContaining(['--network', 'bridge', '--env', 'FIXTURE_CREDENTIAL']),
  )
  expect(JSON.stringify(calls())).not.toContain('fixture-value')
  f.env.WHOLELOOP_TEST_DOCKER_FAIL = '1'
  const refused = await f.invoke('check')
  expect(refused.code).toBe(3)
  expect(refused.result.message).toContain('Docker could not create the container.')
  expect(refused.result.message).toContain('fixture image missing')
  expect(refused.result.next).toContain('run.project environment')
  const count = calls().length
  expect((await f.invoke('config', 'bind', 'run.project', 'none', '--user')).code).toBe(0)
  expect(projectRunner(f.root, f.env)).toEqual({ location: 'local', source: null, scope: 'user' })
  expect((await f.invoke('check')).result.checks).toMatchObject([
    { exitCode: 125, location: 'local' },
  ])
  expect(calls()).toHaveLength(count)
})

it('gives the token of a private registry to the setup alone, as the guide says', async () => {
  const guide =
    readFileSync('docs/extending/environments.md', 'utf8').split('### Container')[1] ?? ''
  const wrapper = /```sh\n([\s\S]*?)\n```/.exec(guide)?.[1] ?? ''
  const f = fixture({ '.wholeloop/run-container.sh': wrapper })
  const log = join(f.bin, 'docker.log')
  writeFileSync(
    join(f.bin, 'docker'),
    `#!/bin/sh\necho "$*" >> '${log}'\ncase "$1" in create) echo fixture-id ;; inspect) echo exited:0: ;; esac\n`,
    { mode: 0o755 },
  )
  const bound = 'sh .wholeloop/run-container.sh'
  expect((await f.invoke('config', 'bind', 'run.project', 'command', bound)).code).toBe(0)
  const runner = projectRunner(f.root, f.env)
  const run = (command: string, purpose?: 'setup', NPM_TOKEN = 'fixture-value') =>
    runProjectCommand(
      command,
      { cwd: f.root, env: { ...f.env, NPM_TOKEN }, timeoutMs: 120_000 },
      runner,
      purpose,
    )
  const created = () =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => /^create/.test(line))
  expect((await run('npm ci', 'setup')).exitCode).toBe(0)
  expect(created().at(-1)).toContain('--network bridge --env NPM_TOKEN --user')
  expect((await run('npm test')).exitCode).toBe(0)
  expect(created().at(-1)).toMatch(/--network none .*--user/)
  expect(readFileSync(log, 'utf8')).not.toContain('fixture-value')
  await expect(run('npm ci', 'setup', '')).rejects.toThrow('Set NPM_TOKEN to install')
})

it('runs the documented remote wrapper against a disposable fixture host', async () => {
  const guide =
    readFileSync('docs/extending/environments.md', 'utf8').split('### Remote host')[1] ?? ''
  const recipe = /```json\n([\s\S]*?)\n```/.exec(guide)?.[1] ?? ''
  const wrapper = /```sh\n([\s\S]*?)\n```/.exec(guide)?.[1] ?? ''
  const f = fixture({
    '.wholeloop/recipes/example-remote/recipe.json': recipe,
    '.wholeloop/run-remote.sh': wrapper,
  })
  const host = tempDir()
  // SSH's fixture host executes the remote shell in a different environment, with the shared path.
  writeFileSync(
    join(f.bin, 'ssh'),
    `#!/usr/bin/env node
const { spawnSync } = require('node:child_process')
if (process.argv[2] !== 'build-host' || process.env.WHOLELOOP_TEST_REMOTE_DOWN) process.exit(255)
const child = spawnSync('sh', ['-c', process.argv[3]], { cwd: ${JSON.stringify(host)}, env: { PATH: process.env.PATH, FIXTURE_HOST: 'remote' }, stdio: 'inherit' })
process.exit(child.status ?? 255)
`,
    { mode: 0o755 },
  )
  const detected = await f.invoke('config', 'detect')
  expect(detected.result.proposals).toContainEqual(
    expect.objectContaining({ recipe: 'example-remote', unbound: ['run.project'] }),
  )
  expect(detected.result.recipeCatalog).toContainEqual(
    expect.objectContaining({ name: 'example-remote', valid: true }),
  )
  expect((await f.invoke('config', 'apply', 'example-remote')).code).toBe(0)
  const runner = projectRunner(f.root, f.env)
  const options = { cwd: f.root, env: f.env, timeoutMs: 120_000 }
  const result = await runProjectCommand(
    `printf '%s' "$FIXTURE_HOST:$(pwd):a'b"; exit 255`,
    options,
    runner,
  )
  expect(result).toMatchObject({ exitCode: 255, output: `remote:${f.root}:a'b` })
  f.env.WHOLELOOP_TEST_REMOTE_DOWN = '1'
  await expect(runProjectCommand('true', options, runner)).rejects.toThrow(
    'Cannot reach the build host or enter the worktree.',
  )
})
