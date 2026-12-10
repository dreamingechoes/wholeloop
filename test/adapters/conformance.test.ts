// Registering a new adapter makes it run the same contract with its own native fixtures (#220).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS, DEFAULT_ADAPTER } from '../../adapters/index.js'
import { run } from '../../src/cli/run.js'
import type { Scope } from '../../src/install/adapter.js'
import { readRecord } from '../../src/install/files.js'
import { SKILLS } from '../../src/install/skills.js'
import { adapterFixture } from '../helpers/adapter-fixture.js'

const start = Date.parse('2026-12-01T10:00:00Z')
const time = (second: number) => new Date(start + second * 1000)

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
    const f = adapterFixture(adapter)
    expect(adapter.hasRule(f.withRule)).toBe(true)
    expect(adapter.hasRule(f.withoutRule)).toBe(false)
    expect(() => adapter.hasRule('{ broken syntax')).not.toThrow()
    expect(adapter.hasRule(adapter.ruleSnippet)).toBe(true)
    expect(adapter.session(f.env)).toBe(f.sessionId)
    expect(adapter.session({})).toBeNull()
    expect(adapter.processNames.length).toBeGreaterThan(0)
    expect(adapter.invoke('wl-plan', 'Trim names')).toContain('wl-plan Trim names')
  })

  it.skipIf(!adapter.readSession)('reads native session records (requires a local record)', () => {
    const f = adapterFixture(adapter)
    const entries = adapter.readSession?.(f.sessionId, f.context)
    expect(entries, 'readSession must read session.jsonl and subagent.jsonl').toBeTruthy()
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
    expect(adapter.findSessions?.(f.root, time(0), time(10), f.context)).toEqual([f.sessionId])
    expect(adapter.findSessions?.(f.root, time(-300), time(-200), f.context)).toEqual([])
  })
})

it('names the fixture a registered adapter is missing', () => {
  const adapter = { ...DEFAULT_ADAPTER, id: 'without-fixtures' }
  const registry = { ...ADAPTERS, [adapter.id]: adapter }
  expect(() => Object.values(registry).map((registered) => adapterFixture(registered))).toThrow(
    'test/fixtures/adapters/without-fixtures/fixture.json',
  )
})
