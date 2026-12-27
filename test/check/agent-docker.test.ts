// What the recipe agent-docker asks Docker for, and what its proxy lets through (#609).
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { endEnvironment } from '../../src/agent/environment.js'
import { wrapperVariables } from '../../src/agent/turn.js'
import { runCommand } from '../../src/shared/process.js'
import { tempDir } from '../helpers/temp.js'

const recipe = readFileSync('recipes/agent-docker/recipe.json', 'utf8')
const source = (hosts: string): string =>
  JSON.parse(recipe)
    .bindings['run.agent'].source.replaceAll('{{image}}', "'example/agents:1'")
    .replaceAll('{{hosts}}', `'${hosts}'`)

/** Observes the arguments, and answers as Docker does. */
function docker() {
  const bin = tempDir()
  const log = join(bin, 'docker.jsonl')
  writeExecutable(
    join(bin, 'docker'),
    `#!/usr/bin/env node
const { appendFileSync, existsSync } = require('node:fs')
const args = process.argv.slice(2)
appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n')
const [first, second] = args
if (first === 'image' && existsSync(${JSON.stringify(join(bin, 'no-image'))})) process.exit(1)
if (first === 'logs') console.log('ready')
if (first === 'info') console.log('[name=seccomp]')
if (first === 'ps' || (first === 'network' && second === 'ls')) console.log('one\\ntwo')
if (first === 'start') { console.log('what the client says'); process.exit(7) }
if (first === 'inspect') console.log('exited:7:')
`,
  )
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` }
  const calls = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as string[])
  return { bin, env, calls }
}

async function start(f: ReturnType<typeof docker>, hosts = 'none') {
  const failure = join(f.bin, 'failure')
  const told = wrapperVariables({
    ...{ command: 'exec client', run: 'titles-1', turn: 'wl-a1b2c3-titles-1', work: '/work/a b' },
    ...{ write: ['/work/a b', '/store/home'], read: ['/work/a b/.git'], failure },
    ...{ variables: ['SOME_TOKEN'], hosts: ['api.example.invalid'] },
  })
  const result = await runCommand(source(hosts), {
    ...{ cwd: f.bin, timeoutMs: 120_000 },
    env: { ...f.env, SOME_TOKEN: 'fixture-word', ...told },
  })
  return { ...result, failure: existsSync(failure) ? readFileSync(failure, 'utf8').trim() : null }
}

it('starts a turn with its folders and names, and without a way out but the proxy', async () => {
  const f = docker()
  const { exitCode, output, failure } = await start(f, 'models.example.invalid:8000')
  expect({ exitCode, failure }).toEqual({ exitCode: 7, failure: null })
  expect(output).toContain('what the client says')
  const calls = f.calls()
  const [network] = calls.filter(([first, second]) => `${first} ${second}` === 'network create')
  expect(network).toContain('--internal')
  const proxy = calls.find(([first]) => first === 'run') ?? []
  expect(proxy).toEqual(expect.arrayContaining(['--read-only', '--cap-drop', 'ALL', '--pull']))
  expect(proxy).toContain('ALLOW=api.example.invalid,models.example.invalid:8000')
  const turn = calls.find(([first]) => first === 'create') ?? []
  const mounts = turn.filter((_, at) => turn[at - 1] === '--mount')
  expect(mounts).toEqual([
    'type=bind,source=/work/a b,target=/work/a b',
    'type=bind,source=/store/home,target=/store/home',
    'type=bind,source=/work/a b/.git,target=/work/a b/.git,readonly',
  ])
  expect(turn.filter((_, at) => turn[at - 1] === '--network')).toEqual(['wl-a1b2c3-titles-1'])
  expect(turn).toEqual(
    expect.arrayContaining([
      ...['--cap-drop', 'no-new-privileges', 'SOME_TOKEN', 'wholeloop.run=titles-1'],
      ...['wholeloop.turn=wl-a1b2c3-titles-1', 'HTTPS_PROXY=http://proxy:8080'],
      ...['--user', `${process.getuid?.()}:${process.getgid?.()}`],
    ]),
  )
  expect(turn.slice(-4)).toEqual(['example/agents:1', 'sh', '-c', 'exec client'])
  // Everybody on this machine can read the arguments of a program.
  expect(JSON.stringify(calls)).not.toContain('fixture-word')
})

it('says that the image is not there, and starts nothing', async () => {
  const f = docker()
  writeFileSync(join(f.bin, 'no-image'), '')
  expect(await start(f)).toMatchObject({
    failure: 'Docker has no image example/agents:1, or does not answer.',
  })
  expect(f.calls().every(([first]) => first === 'image')).toBe(true)
})

it.each([
  ['wl-a1b2c3-titles-1', 'label=wholeloop.turn=wl-a1b2c3-titles-1'],
  ['', 'label=wholeloop.run=titles-1'],
])('removes what has the label of the turn or of the run: %s', async (turn, label) => {
  const f = docker()
  const environment = { location: 'agent-docker', source: source('none'), directory: f.bin }
  await endEnvironment(environment, { run: 'titles-1', turn }, f.env)
  expect(f.calls()).toEqual([
    ['ps', '-aq', '--filter', label],
    ['rm', '-f', 'one', 'two'],
    ['network', 'ls', '-q', '--filter', label],
    ['network', 'rm', 'one', 'two'],
  ])
})

it('lets only the named addresses through its proxy', async () => {
  const listen = (text: string) =>
    new Promise<{ port: number; close: () => void }>((resolve) => {
      const server = createServer((_, response) => response.end(text))
      server.listen(0, '127.0.0.1', () =>
        resolve({ port: (server.address() as { port: number }).port, close: () => server.close() }),
      )
    })
  const [model, other] = [await listen('the model'), await listen('another')]
  const f = docker()
  await start(f, `127.0.0.1:${model.port}`)
  const script = (f.calls().find(([first]) => first === 'run') ?? []).at(-1) ?? ''
  // The same program, on a port that is free here.
  const free = script.replace(
    'listen(8080, () => console.log("ready"))',
    'listen(0, "127.0.0.1", function () { console.log(this.address().port) })',
  )
  expect(free).not.toBe(script)
  const proxy: ChildProcess = spawn(process.execPath, ['-e', free], {
    env: { ALLOW: `127.0.0.1:${model.port}` },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  try {
    const port = await new Promise<number>((resolve) =>
      proxy.stdout?.once('data', (data) => resolve(Number(data))),
    )
    const ask = (method: string, path: string) =>
      new Promise<number | undefined>((resolve, reject) => {
        const asked = request({ port, method, path, host: '127.0.0.1' })
        asked.on('response', (response) => resolve(response.resume().statusCode))
        asked.on('connect', (response, socket) => {
          socket.destroy()
          resolve(response.statusCode)
        })
        asked.on('error', reject).end()
      })
    expect(await ask('GET', `http://127.0.0.1:${model.port}/v1`)).toBe(200)
    expect(await ask('CONNECT', `127.0.0.1:${model.port}`)).toBe(200)
    expect(await ask('GET', `http://127.0.0.1:${other.port}/`)).toBe(403)
    expect(await ask('CONNECT', `127.0.0.1:${other.port}`)).toBe(403)
    expect(await ask('CONNECT', 'example.invalid:443')).toBe(403)
    expect(await ask('GET', '/')).toBe(403)
  } finally {
    proxy.kill()
    model.close()
    other.close()
  }
})

it('is a script that a shell without extensions reads, and so is the one of the guide', () => {
  const guide =
    readFileSync('docs/extending/environments.md', 'utf8').split('### Your own wrapper')[1] ?? ''
  const own = /```sh\n([\s\S]*?)\n```/.exec(guide)?.[1] ?? ''
  expect(own).toContain('WHOLELOOP_WRITE')
  for (const script of [source('none'), own])
    expect(() => execFileSync('sh', ['-n', '-c', script])).not.toThrow()
})
