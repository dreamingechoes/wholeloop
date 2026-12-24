// Registering a new adapter makes it run the same contract with its own native fixtures (#220).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { ADAPTERS, DEFAULT_ADAPTER } from '../../adapters/index.js'
import { run } from '../../src/cli/run.js'
import type { ClientAdapter, Scope, SessionEntry } from '../../src/install/adapter.js'
import { moduleFindings } from '../../src/install/extensions.js'
import { readRecord } from '../../src/install/files.js'
import { SKILLS } from '../../src/install/skills.js'
import { adapterFixture } from '../helpers/adapter-fixture.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'

const start = Date.parse('2026-12-01T10:00:00Z')
const time = (second: number) => new Date(start + second * 1000)

// Exercise the same reading cases without making a real client part of the fixture loader.
const databaseAdapter: ClientAdapter = {
  ...DEFAULT_ADAPTER,
  id: 'fixture-db',
  environment: { sessionVariables: ['FIXTURE_SESSION'], configVariables: ['FIXTURE_CONFIG'] },
  session: (env) => env.FIXTURE_SESSION || null,
  readSession(id, { home }) {
    const database = new DatabaseSync(join(home, 'records.db'), { readOnly: true })
    try {
      return database
        .prepare('SELECT payload FROM entries WHERE session = ? ORDER BY at')
        .all(id)
        .map((row): SessionEntry => JSON.parse(String(row.payload)))
    } finally {
      database.close()
    }
  },
  findSessions: undefined,
}

describe.each(Object.values(ADAPTERS))('adapter $id', (adapter) => {
  it.each(['user', 'project'] as Scope[])(
    'installs, checks and removes skills at %s scope',
    async (scope) => {
      const f = adapterFixture(adapter, false)
      const { skills, settings } = f.paths(scope)
      expect(adapter.skillsDir(scope, f.context)).toBe(skills)
      expect(adapter.settingsFile(scope, f.context)).toBe(settings)
      mkdirSync(dirname(settings), { recursive: true })
      writeFileSync(settings, f.withoutRule)
      const install = ['install', adapter.id, '--scope', scope]
      const out = f.io()
      expect(await run(install, out), out.stderr.join('\n')).toBe(0)
      expect(out.stdout.join('\n')).toContain(adapter.ruleSnippet)
      expect(readFileSync(settings, 'utf8')).toBe(f.withoutRule)
      expect(readRecord(skills)?.client).toBe(adapter.id)
      for (const [name, files] of Object.entries(SKILLS))
        for (const [path, content] of Object.entries(files))
          expect(readFileSync(join(skills, name, path), 'utf8')).toBe(content)
      expect(await run(['doctor'], f.io())).toBe(1)
      writeFileSync(settings, f.withRule)
      const repeat = f.io()
      expect(await run(install, repeat)).toBe(0)
      expect(repeat.stdout.join('\n')).toContain('Already installed')
      expect(await run(['doctor'], f.io())).toBe(0)
      expect(await run(['uninstall', adapter.id, '--scope', scope], f.io())).toBe(0)
      expect(existsSync(join(skills, 'wl-plan', 'SKILL.md'))).toBe(false)
      expect(readRecord(skills)).toBeNull()
      expect(readFileSync(settings, 'utf8')).toBe(f.withRule)
    },
  )

  it('recognises its rule and session, and formats an invocation', () => {
    expect(moduleFindings(adapter, adapter.id).every(({ ok }) => ok)).toBe(true)
    const f = adapterFixture(adapter)
    expect(adapter.hasRule(f.withRule)).toBe(true)
    expect(adapter.hasRule(f.withoutRule)).toBe(false)
    expect(() => adapter.hasRule('{ broken syntax')).not.toThrow()
    expect(adapter.hasRule(adapter.ruleSnippet)).toBe(true)
    expect(adapter.session(f.env)).toBe(f.sessionId)
    expect(Object.keys(f.sessionEnv)).toEqual(
      expect.arrayContaining([...adapter.environment.sessionVariables]),
    )
    const withoutSession = { ...f.env }
    for (const name of adapter.environment.sessionVariables) delete withoutSession[name]
    expect(adapter.session(withoutSession)).toBeNull()
    expect(adapter.processNames.length).toBeGreaterThan(0)
    expect(adapter.invoke('wl-plan', 'Trim names')).toContain('wl-plan Trim names')
  })

  it('starts and resumes a native turn with the selected model', () => {
    const prompt = 'Plan one change.'
    const model = 'fixture/local'
    const session = 'fixture-session'
    const first = adapter.headless.start({ prompt, model })
    const resumed = adapter.headless.start({ prompt, model, session })
    expect(first.args).toEqual(expect.arrayContaining([prompt, model]))
    expect(first.args).not.toContain(session)
    expect(resumed.args).toEqual(expect.arrayContaining([prompt, model, session]))
    expect(adapter.headless.trace('malformed output')).toEqual({ commands: [] })
    const native = {
      claude: { type: 'result', session_id: session, is_error: true, errors: ['Unavailable'] },
      codex: { type: 'turn.failed', thread_id: session, error: { message: 'Unavailable' } },
      opencode: { type: 'error', sessionID: session, error: { message: 'Unavailable' } },
    }[adapter.id]
    expect(adapter.headless.trace(JSON.stringify(native))).toMatchObject({
      session,
      error: 'Unavailable',
    })
  })

  it.skipIf(!adapter.findSessions)('finds sessions in the requested time window', () => {
    const f = adapterFixture(adapter)
    expect(adapter.findSessions?.(f.root, time(0), time(10), f.context)).toEqual([f.sessionId])
    expect(adapter.findSessions?.(f.root, time(-300), time(-200), f.context)).toEqual([])
  })
})

describe.each([...Object.values(ADAPTERS), databaseAdapter])('adapter $id', (adapter) => {
  it.skipIf(!adapter.readSession)('reads native session records (requires a local record)', () => {
    const f = adapterFixture(adapter)
    const entries = adapter.readSession?.(f.sessionId, f.context)
    expect(entries, 'readSession must read the fixture session and its subagent').toBeTruthy()
    const times = entries?.map(({ at }) => at)
    expect(times).toEqual([...(times ?? [])].sort())
    expect(entries?.filter(({ role }) => role === 'person')).toMatchObject([
      { at: time(2).toISOString(), role: 'person', skill: 'wl-plan' },
    ])
    const entry = (second: number) => entries?.find(({ at }) => at === time(second).toISOString())
    expect(entry(1)?.role).toBe('other')
    expect(entry(4)?.role).toBe('other')
    expect(entry(3)?.message).toBeTruthy()
    expect(entry(5)?.message).toBe(entry(3)?.message)
    // The entry that carries the usage names the model that spent it.
    if (Object.hasOwn(ADAPTERS, adapter.id))
      expect(
        entries?.filter(({ model, subagent }) => model === 'fixture/fixture-model' && !subagent),
      ).toHaveLength(1)
    expect(entry(6)).toMatchObject({
      role: 'other',
      subagent: true,
      subagentId: expect.any(String),
    })
    expect(entry(7)).toMatchObject({
      role: 'agent',
      subagent: true,
      subagentId: entry(6)?.subagentId,
    })
  })
})

it('names the fixture a registered adapter is missing', () => {
  const adapter = { ...DEFAULT_ADAPTER, id: 'without-fixtures' }
  const registry = { ...ADAPTERS, [adapter.id]: adapter }
  expect(() => Object.values(registry).map((registered) => adapterFixture(registered))).toThrow(
    'test/fixtures/adapters/without-fixtures/fixture.json',
  )
})

it('isolates and reports variables for an added adapter', async () => {
  const registry = ADAPTERS as Record<string, ClientAdapter>
  const f = adapterFixture(DEFAULT_ADAPTER)
  registry[databaseAdapter.id] = databaseAdapter
  try {
    const env = isolatedClientEnv({ FIXTURE_SESSION: 'inherited', FIXTURE_CONFIG: '/real-config' })
    expect(env.FIXTURE_SESSION).toBeUndefined()
    expect(env.FIXTURE_CONFIG).toBe(join(env.HOME ?? '', 'fixture_config'))
    const io = memoryIo(f.root, { ...f.env, FIXTURE_SESSION: 'inherited', PATH: '' })
    await run(['doctor', '--json'], io)
    expect(JSON.parse(io.stdout.join('')).session).toMatchObject({
      reason: 'no matching client process',
      ignored: expect.arrayContaining([
        { client: databaseAdapter.id, id: 'inherited', variables: ['FIXTURE_SESSION'] },
      ]),
    })
    const unknown = f.io()
    expect(await run(['doctor', 'unknown'], unknown)).toBe(2)
    expect(unknown.stderr.join('')).toContain(`Name a client: ${Object.keys(ADAPTERS).join(', ')}.`)
  } finally {
    delete registry[databaseAdapter.id]
  }
})

it('gives a turn without pages no way to open one', () => {
  const start = (id: string, pages?: false) =>
    ADAPTERS[id]?.headless.start({ prompt: 'Check it.', cwd: '/fixture', writes: [], pages })
  // The sandbox has no network, but the model's own search does not go through it.
  expect(start('codex', false)?.args).toContain('web_search="disabled"')
  expect(start('codex')?.args).not.toContain('web_search="disabled"')
  const claude = start('claude', false)?.args ?? []
  expect(claude[claude.indexOf('--tools') + 1]).toBe('Read,Glob,Grep,Edit,Write,Skill,Bash')
  expect(claude[claude.indexOf('--allowedTools') + 1]).toBe('Bash(wl:*)')
  const opencode = JSON.parse(start('opencode', false)?.env?.OPENCODE_CONFIG_CONTENT ?? '{}')
  expect(opencode.permissions[0]).toEqual({ action: '*', resource: '*', effect: 'deny' })
  expect(JSON.stringify(opencode)).not.toMatch(/web|fetch/)
})

it.each(['claude', 'codex', 'opencode'])('gives a reviewer on %s no file to change', (id) => {
  const { args = [], env } =
    ADAPTERS[id]?.headless.start({
      ...{ prompt: 'Review it.', cwd: '/fixture', writes: [], pages: false },
    }) ?? {}
  if (id === 'claude') {
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('default')
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('Bash(wl:*)')
  } else if (id === 'codex') {
    // It has no rule for each file: wl compares the checkout afterwards.
    expect(args.join(' ')).toContain(
      'network_access=false -c sandbox_workspace_write.writable_roots=[]',
    )
  } else {
    const { permissions } = JSON.parse(env?.OPENCODE_CONFIG_CONTENT ?? '{}')
    expect(permissions[0]).toEqual({ action: '*', resource: '*', effect: 'deny' })
    const allowed = permissions.filter(({ effect }: { effect: string }) => effect === 'allow')
    expect(allowed.map(({ action }: { action: string }) => action)).not.toContain('edit')
  }
})

it('scopes headless file edits to the current location and reads to the planned evidence', () => {
  const adapter = ADAPTERS.opencode
  const result = adapter?.headless.start({
    prompt: 'Build the checked spec.',
    cwd: '/fixture/worktree',
    writes: ['/fixture/worktree/titles.js'],
    skills: ['wl-build'],
    reads: ['/fixture/plans/trim-titles/spec.md'],
  })
  const permissions = JSON.parse(result?.env?.OPENCODE_CONFIG_CONTENT ?? '{}').permissions
  expect(permissions.filter(({ action }: { action: string }) => action === 'skill')).toEqual([
    { action: 'skill', resource: 'wl-build', effect: 'allow' },
  ])
  expect(permissions).toEqual(
    expect.arrayContaining([
      { action: '*', resource: '*', effect: 'deny' },
      { action: 'skill', resource: 'wl-build', effect: 'allow' },
      { action: 'edit', resource: 'titles.js', effect: 'allow' },
      { action: 'external_directory', resource: '/fixture/plans/trim-titles/*', effect: 'allow' },
    ]),
  )
})
