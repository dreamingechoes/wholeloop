// Recipe evidence comes from local files and executables, and applying it only writes bindings.
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { recipeSchema } from '../../src/contracts/integrations.js'
import { matches } from '../../src/contracts/validate.js'
import { resolveBindings } from '../../src/integrations/bindings.js'
import { commandValue } from '../../src/integrations/tool-value.js'
import { findOnPath } from '../../src/shared/path-command.js'
import { runCommand } from '../../src/shared/process.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

function workspace(files: Record<string, string> = {}) {
  const repo = tempRepo({ 'README.md': '# Fixture\n', ...files })
  const home = tempDir()
  const bin = tempDir()
  const store = tempDir()
  const env = {
    ...isolatedClientEnv(),
    HOME: home,
    WHOLELOOP_HOME: store,
    CLAUDE_CONFIG_DIR: undefined,
    CODEX_HOME: join(home, '.codex'),
    OPENCODE_CONFIG_DIR: join(home, 'opencode'),
    OPENCODE_CONFIG: undefined,
    OPENCODE_CONFIG_CONTENT: undefined,
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
  }
  const invoke = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  return { repo, home, bin, store, env, invoke }
}

it('keeps repository choices, fills the user layer separately and reads explicit user overrides', async () => {
  const { repo, store, invoke } = workspace()
  await invoke('config', 'bind', 'metric.page-weight', 'person', 'weekly report')
  const file = join(repo, '.wholeloop', 'config.json')
  const original = readFileSync(file, 'utf8')
  for (const flags of [[], ['--user']]) {
    const kept = await invoke('config', 'apply', 'http-page-weight', ...flags, '--json')
    expect(kept.code, kept.err).toBe(0)
    expect(JSON.parse(kept.out)).toMatchObject({
      added: [],
      kept: [{ point: 'metric.page-weight', channel: 'person' }],
    })
  }
  expect(existsSync(join(store, 'config.json'))).toBe(false)
  const added = await invoke('config', 'apply', 'flipper-exposure', '--user', '--json')
  expect(added.code, added.err).toBe(0)
  expect(JSON.parse(added.out)).toMatchObject({
    scope: 'user',
    added: [{ point: 'flag.checkout' }],
  })
  expect(readFileSync(file, 'utf8')).toBe(original)
  await invoke('config', 'bind', 'metric.page-weight', 'command', 'printf 42', '--user')
  const shown = await invoke('config', 'show', '--json')
  expect(JSON.parse(shown.out)).toMatchObject({
    unbound: [
      'prd.import',
      'prd.publish',
      'tasks.track',
      'tasks.queue',
      'tasks.item',
      'tasks.comment',
      'tasks.move',
      'run.project',
      'run.agent',
      'notify.person',
      'board.publish',
      'errors.read',
    ],
    bindings: [{ point: 'metric.page-weight', source: 'printf 42' }],
    integrations: [{ point: 'flag.checkout' }],
  })
  expect(
    resolveBindings(repo, store).find(({ point }) => point === 'metric.page-weight')?.source,
  ).toBe('printf 42')
})

it('proposes from native MCP settings, a PATH executable and four manifest formats', async () => {
  const { home, bin, invoke } = workspace({
    'package.json': '{"dependencies":{"posthog-js":"1"}}',
    Gemfile: 'gem "flipper"\n',
    'pyproject.toml': '[project]\nname = "unrelated"\ndependencies = [\n  "posthog>=2",\n]\n',
    'go.mod':
      'module example.invalid/fixture\n\nrequire (\n  github.com/posthog/posthog-go v1.0.0\n)\n',
    '.mcp.json': '{"mcpServers":{"posthog":{"command":"read-analytics"}}}',
    'opencode.jsonc':
      '{ // configuration\n"mcp":{"servers":{"posthog":{},"disabled":{"disabled":true}}},\n}',
  })
  mkdirSync(join(home, '.codex'))
  writeFileSync(
    join(home, '.codex', 'config.toml'),
    '[mcp_servers.posthog]\ncommand = "read-analytics"\n[mcp_servers.off]\nenabled = false\n',
  )
  writeFileSync(join(bin, 'curl'), '#!/bin/sh\nexit 99\n', { mode: 0o755 })
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nexit 99\n', { mode: 0o755 })
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\nexit 99\n', { mode: 0o755 })
  const detected = await invoke('config', 'detect', '--json')
  expect(detected.code, detected.err).toBe(0)
  const found = JSON.parse(detected.out)
  const { mcp, dependencies } = found
  // Desktop notifiers ship with the machine running the gate. Their own test isolates PATH.
  const desktop = (name: string) => ['osascript', 'notify-send'].includes(name)
  const cli = found.cli.filter((name: string) => !desktop(name))
  const proposals = found.proposals.filter(
    ({ recipe }: { recipe: string }) => !recipe.startsWith('notify-'),
  )
  expect(mcp).toEqual(
    ['claude', 'codex', 'opencode'].map((client) => ({ client, server: 'posthog' })),
  )
  expect(cli).toEqual(['curl', 'docker', 'gh'])
  expect(dependencies).toEqual(
    expect.arrayContaining([
      { file: 'package.json', name: 'posthog-js' },
      { file: 'Gemfile', name: 'flipper' },
      { file: 'pyproject.toml', name: 'posthog' },
      { file: 'go.mod', name: 'github.com/posthog/posthog-go' },
    ]),
  )
  expect(proposals.map(({ command }: { command: string }) => command)).toEqual([
    'wl config apply agent-docker --value image="<an image of yours with the client, Git and Node.js>" --value hosts="<other addresses that a turn needs, such as host.docker.internal:11434, or none>"',
    'wl config apply container-docker --value hosts="<the addresses that the setup needs, such as registry.npmjs.org, or none>"',
    'wl config apply flipper-exposure',
    'wl config apply github-column --value owner="<the account that has the project>" --value project="<the number of the project>" --value column="<the name of the column>"',
    'wl config apply github-issues',
    'wl config apply github-milestone --value milestone="<the title of the milestone>"',
    'wl config apply http-page-weight',
    'wl config apply posthog-signups',
  ])
  const doctor = await invoke('doctor', '--json')
  expect(JSON.parse(doctor.out).recipes).toEqual(found.proposals)
  expect((await invoke('config', 'apply', 'posthog-signups')).code).toBe(0)
  expect(JSON.parse((await invoke('config', 'detect', '--json')).out).proposals).not.toContainEqual(
    expect.objectContaining({ recipe: 'posthog-signups' }),
  )
})

it('accepts a repository recipe without changing the catalog and rejects credential fields', async () => {
  const declarations = {
    bindings: { 'tasks.track': { channel: 'client-tool', source: 'tracker.list' } },
    detect: { dependencies: { 'pyproject.toml': ['example_sdk'] } },
  }
  const { invoke, repo, store } = workspace({
    'pyproject.toml': '[tool.poetry.dependencies]\npython = "^3.13"\nexample-sdk = "^1.0"\n',
    'recipes/tracker/recipe.json': JSON.stringify(declarations),
    'recipes/invalid/skill.md': '# Setup\n',
  })
  const blob = JSON.parse((await invoke('config', 'detect', '--json')).out)
  expect(blob.proposals).toContainEqual(expect.objectContaining({ recipe: 'tracker' }))
  expect((await invoke('config', 'apply', 'tracker')).code).toBe(0)
  expect(resolveBindings(repo, store)).toEqual([
    { point: 'tasks.track', channel: 'client-tool', source: 'tracker.list' },
  ])
  writeFileSync(
    join(repo, 'recipes', 'invalid', 'recipe.json'),
    JSON.stringify({ ...declarations, credentials: {} }),
  )
  expect(await invoke('config', 'apply', 'invalid')).toMatchObject({ code: 3 })
  const detected = JSON.parse((await invoke('config', 'detect', '--json')).out)
  expect(detected.recipeCatalog).toContainEqual(
    expect.objectContaining({ name: 'invalid', source: 'repository', valid: false, loaded: false }),
  )
  expect(detected.proposals).not.toContainEqual(expect.objectContaining({ recipe: 'invalid' }))
  const doctor = JSON.parse((await invoke('doctor', '--json')).out)
  expect(doctor.findings).toContainEqual(
    expect.objectContaining({ name: 'recipe invalid', ok: false }),
  )
  expect(doctor.recipeCatalog).toEqual(detected.recipeCatalog)
})

it('loads the repository, user and bundled recipes in order and reports their sources', async () => {
  const name = 'http-page-weight'
  const declaration = (source: string) =>
    JSON.stringify({
      bindings: { 'metric.page-weight': { channel: 'command', source } },
      detect: { cli: ['reader'] },
    })
  const path = `.wholeloop/recipes/${name}/recipe.json`
  const { repo, store, bin, invoke } = workspace({ [path]: declaration('printf 17') })
  const personal = join(store, 'recipes', name)
  mkdirSync(personal, { recursive: true })
  writeFileSync(join(personal, 'recipe.json'), declaration('printf 11'))
  writeFileSync(join(bin, 'reader'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const loaded = async (command: string[]) =>
    JSON.parse((await invoke(...command, '--json')).out).recipeCatalog.filter(
      (entry: { name: string; loaded: boolean }) => entry.name === name && entry.loaded,
    )
  expect(await loaded(['config', 'detect'])).toEqual([
    expect.objectContaining({ source: 'repository', file: join(repo, path), valid: true }),
  ])
  expect(await loaded(['doctor'])).toEqual(await loaded(['config', 'detect']))
  const applied = await invoke('config', 'apply', name, '--json')
  expect(applied.code, applied.err).toBe(0)
  expect(JSON.parse(applied.out).added[0].source).toBe('printf 17')
  const legacy = join(repo, 'recipes', name)
  mkdirSync(legacy, { recursive: true })
  writeFileSync(join(legacy, 'recipe.json'), declaration('printf 13'))
  expect(await loaded(['config', 'detect'])).toEqual([
    expect.objectContaining({ source: 'repository', file: join(repo, path) }),
  ])
  // An invalid higher priority file is reported and the valid lower source is still available.
  writeFileSync(join(repo, path), '{}')
  expect(await loaded(['config', 'detect'])).toEqual([
    expect.objectContaining({ source: 'repository', file: join(legacy, 'recipe.json') }),
  ])
  rmSync(join(legacy, 'recipe.json'))
  expect(await loaded(['config', 'detect'])).toEqual([
    expect.objectContaining({ source: 'user', file: join(personal, 'recipe.json') }),
  ])
  rmSync(join(personal, 'recipe.json'))
  expect(await loaded(['doctor'])).toEqual([expect.objectContaining({ source: 'bundled' })])
})

it('applies the shipped examples and executes their real readers against fixtures', async () => {
  const { repo, store, bin, env, invoke } = workspace()
  // The token is generated in memory. The fixture only observes whether the request used it.
  const token = randomUUID()
  let analyticsAuthorized = false
  let analyticsQuery = ''
  const server = createServer((request, response) => {
    if (request.url === '/') return response.end('Five!')
    if (request.url !== '/api/projects/7/query/' || request.method !== 'POST')
      return response.writeHead(404).end()
    analyticsAuthorized = request.headers.authorization === `Bearer ${token}`
    request.on('data', (data) => {
      analyticsQuery += data
    })
    request.on('end', () => response.end(JSON.stringify({ results: [[0]] })))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  const base = `http://127.0.0.1:${address.port}`
  writeFileSync(
    join(bin, 'bundle'),
    `#!/bin/sh
[ "$1" = exec ] && [ "$2" = rails ] && [ "$3" = runner ] || exit 2
case "$4" in *'Flipper[:checkout].percentage_of_actors_value'*) printf '25%%\\n';; *) exit 2;; esac
`,
    { mode: 0o755 },
  )
  const cases = [
    ['http-page-weight', 'metric.page-weight', { value: 5, unit: 'bytes' }],
    ['posthog-signups', 'metric.signups', { value: 0 }],
    ['flipper-exposure', 'flag.checkout', { value: 25, unit: '%' }],
  ] as const
  try {
    for (const [recipe, point, expected] of cases) {
      const applied = await invoke('config', 'apply', recipe)
      expect(applied.code, applied.err).toBe(0)
      const binding = resolveBindings(repo, store).find((binding) => binding.point === point)
      expect(binding?.channel).toBe('command')
      const result = await runCommand(binding?.source ?? '', {
        cwd: repo,
        env: {
          ...env,
          WHOLELOOP_PAGE_URL: base,
          POSTHOG_HOST: base,
          POSTHOG_PROJECT_ID: '7',
          POSTHOG_API_KEY: token,
        },
        timeoutMs: 120_000,
      })
      expect(result.exitCode, result.output).toBe(0)
      expect(commandValue(result.output, binding?.value)).toEqual(expected)
      expect(result.output).not.toContain(token)
    }
    expect(analyticsAuthorized).toBe(true)
    expect(JSON.parse(analyticsQuery).query).toMatchObject({ kind: 'HogQLQuery' })
    expect(readFileSync(join(repo, '.wholeloop', 'config.json'), 'utf8')).not.toContain(token)
  } finally {
    server.close()
  }
})

it('names an environment that has the text of an earlier recipe, and what gives the new one', async () => {
  const { repo, invoke } = workspace()
  const applied = await invoke('config', 'apply', 'container-docker', '--value', 'hosts=none')
  expect(applied.code, applied.err).toBe(0)
  const told = async () =>
    JSON.parse((await invoke('doctor', '--json')).out).findings.filter(
      ({ name }: { name: string }) => name === 'recipe container-docker',
    )
  expect(await told()).toEqual([])
  const file = join(repo, '.wholeloop', 'config.json')
  const text = readFileSync(file, 'utf8')
  writeFileSync(file, text.replace('fail()', 'stop()'))
  expect(readFileSync(file, 'utf8')).not.toBe(text)
  expect(await told()).toEqual([
    expect.objectContaining({
      ok: true,
      detail: expect.stringContaining('run.project has another text than the one of this version'),
    }),
  ])
})

it('ships recipe declarations with sources and detection only, using environment names for auth', () => {
  const root = new URL('../../recipes/', import.meta.url)
  for (const name of readdirSync(root)) {
    const file = readFileSync(new URL(`${name}/recipe.json`, root), 'utf8')
    const recipe = JSON.parse(file)
    expect(
      Object.keys(recipe)
        .filter((key) => !['note', 'values', 'defaults', 'variables'].includes(key))
        .sort(),
    ).toEqual(['bindings', 'detect'])
    expect(matches(recipeSchema, recipe), name).toBe(true)
    const sources = JSON.stringify(recipe.bindings)
    // A key or an address of the person is only said to be missing when the recipe names it (#627).
    for (const variable of Object.keys(recipe.variables ?? {})) expect(sources).toContain(variable)
    for (const [variable] of sources.matchAll(/\b(?:POSTHOG|WHOLELOOP_PAGE)_[A-Z_]+/g))
      expect(Object.keys(recipe.variables ?? {}), name).toContain(variable)
    for (const { source } of Object.values(recipe.bindings) as { source: string }[]) {
      expect(source).not.toMatch(/Bearer\s+(?!["'])[^\s]+|https?:\/\/[^\s/]+@|ph[cp]_[A-Za-z0-9]+/)
      expect(source).not.toMatch(/(?:token|secret|api[_-]?key)\s*[:=]\s*['"][^'"]+/i)
    }
  }
})

it.each([
  ['notify-macos', 'osascript'],
  ['notify-linux', 'notify-send'],
])('proposes %s for its own tool and passes the message to it literally', async (name, tool) => {
  const { repo, store, bin, env, invoke } = workspace()
  const log = join(bin, 'arguments')
  writeFileSync(join(bin, tool), `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`, { mode: 0o755 })
  // Only this directory and the shell's own, so the machine's real notifier is never found.
  for (const command of ['sh', 'git', 'env', 'ps'])
    symlinkSync(findOnPath(command, process.env) ?? '', join(bin, command))
  env.PATH = bin
  const detected = JSON.parse((await invoke('config', 'detect', '--json')).out)
  expect(
    detected.proposals.filter(({ recipe }: { recipe: string }) => recipe.startsWith('notify-')),
  ).toEqual([
    {
      recipe: name,
      evidence: [`${tool} on PATH`],
      unbound: ['notify.person'],
      command: `wl config apply ${name}`,
    },
  ])
  expect(resolveBindings(repo, store)).toEqual([])
  expect((await invoke('config', 'apply', name, '--user')).code).toBe(0)
  const [binding] = resolveBindings(repo, store)
  expect(binding).toMatchObject({ point: 'notify.person', channel: 'command' })
  const text = 'Use "quotes" or $(touch injected)?'
  const result = await runCommand(binding?.source ?? '', {
    cwd: repo,
    env: {
      ...env,
      WHOLELOOP_NOTIFY_SLUG: 'shorten-titles',
      WHOLELOOP_NOTIFY_KIND: 'question',
      WHOLELOOP_NOTIFY_TEXT: text,
    },
    timeoutMs: 120_000,
  })
  expect(result.exitCode, result.output).toBe(0)
  expect(readFileSync(log, 'utf8').trimEnd().split('\n').slice(-2)).toEqual([
    'wholeloop: shorten-titles (question)',
    text,
  ])
  expect(existsSync(join(repo, 'injected'))).toBe(false)
  expect((await invoke('config', 'bind', 'notify.person', 'person', 'me')).code).toBe(2)
})
