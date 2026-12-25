// Format-specific OpenCode behaviour the shared suite cannot express: both SQLite generations
// it writes, path overrides, and JSONC rule detection (the generic fixtures cover v2 paths).
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { opencode } from '../../adapters/opencode/adapter.js'
import { run } from '../../src/cli/run.js'
import { appendEvent, newRunId, setEventSession } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const at = (second: number) => 1796119200000 + second * 1000
const iso = (second: number) => new Date(at(second)).toISOString()

function home() {
  const root = tempDir('wl-opencode-')
  return { root, home: join(root, 'home'), repo: tempRepo() }
}

async function checkCost(h: ReturnType<typeof home>, session: string, output: number) {
  const store = tempDir()
  setEventSession({ client: opencode.id, id: session })
  try {
    const id = newRunId('trim-names')
    appendEvent(store, id, h.repo, { type: 'plan.started', slug: 'trim-names' }, new Date(at(2)))
    appendEvent(store, id, h.repo, { type: 'plan.approved', hash: 'spec' }, new Date(at(9)))
  } finally {
    setEventSession(null)
  }
  const io = memoryIo(h.repo, { HOME: h.home, WHOLELOOP_HOME: store })
  expect(await run(['cost', 'trim-names', '--json'], io)).toBe(0)
  const payload = JSON.parse(io.stdout.join(''))
  expect(payload.steps).toEqual([
    expect.objectContaining({
      source: 'recorded',
      messages: 1,
      toolCalls: 1,
      tokens: expect.objectContaining({ output }),
    }),
  ])
  expect(payload.total.subagents).toMatchObject({ threads: 1, tokens: { output: 1 } })
}

function database(path: string, sql: string) {
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  try {
    db.exec(sql)
  } finally {
    db.close()
  }
}

const context = (h: ReturnType<typeof home>, env: Record<string, string> = {}) => ({
  home: h.home,
  root: h.repo,
  env: { ...env },
})

it('waits for another conversation that is being written, and still measures this one', async () => {
  const h = home()
  const path = join(h.home, '.local', 'share', 'opencode', 'opencode.db')
  database(
    path,
    `CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);
INSERT INTO session_v2 VALUES ('ses_1', NULL, '/work');
INSERT INTO session_message VALUES ('m1', 'ses_1', 'assistant', 0, ${at(3)}, '{"tokens":{"input":5,"output":4}}');`,
  )
  // Another process holds the lock, because a wait in this one would also stop its release.
  const writer = spawn(
    process.execPath,
    [
      '-e',
      `const db = new (require('node:sqlite').DatabaseSync)(process.argv[1])
db.exec('BEGIN EXCLUSIVE')
console.log('locked')
setTimeout(() => db.exec('COMMIT'), 150)`,
      path,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const ended = once(writer, 'exit')
  await once(writer.stdout, 'data')
  expect(opencode.readSession?.('ses_1', context(h))).toMatchObject([{ usage: { output: 4 } }])
  await ended
})

it('reads a database that is still open elsewhere, and leaves nothing beside it', () => {
  const h = home()
  const folder = join(h.home, '.local', 'share', 'opencode')
  mkdirSync(folder, { recursive: true })
  const db = new DatabaseSync(join(folder, 'opencode.db'))
  try {
    db.exec(`PRAGMA journal_mode = WAL;
PRAGMA wal_autocheckpoint = 0;
CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);
INSERT INTO session_v2 VALUES ('ses_1', NULL, '/work');
INSERT INTO session_message VALUES ('m1', 'ses_1', 'assistant', 0, ${at(3)}, '{"tokens":{"input":5,"output":4}}');`)
    // Its locks are not seen from here, so these are the files that a container has now.
    rmSync(join(folder, 'opencode.db-shm'))
    const read = opencode.readSession?.('ses_1', { ...context(h), elsewhere: true })
    expect(read).toMatchObject([{ usage: { output: 4 } }])
    expect(readdirSync(folder).sort()).toEqual(['opencode.db', 'opencode.db-wal'])
  } finally {
    db.close()
  }
})

describe('opencode paths', () => {
  it('defaults to ~/.config/opencode and ~/.local/share/opencode', () => {
    const h = home()
    expect(opencode.skillsDir('user', context(h))).toBe(
      join(h.home, '.config', 'opencode', 'skills'),
    )
    expect(opencode.settingsFile('user', context(h))).toBe(
      join(h.home, '.config', 'opencode', 'opencode.json'),
    )
    expect(opencode.skillsDir('project', context(h))).toBe(join(h.repo, '.opencode', 'skills'))
  })

  it('honours OPENCODE_CONFIG_DIR over XDG_CONFIG_HOME', () => {
    const h = home()
    const env = { OPENCODE_CONFIG_DIR: '/tmp/cfg', XDG_CONFIG_HOME: '/tmp/xdg' }
    expect(opencode.skillsDir('user', context(h, env))).toBe('/tmp/cfg/skills')
    expect(opencode.settingsFile('user', context(h, { XDG_CONFIG_HOME: '/tmp/xdg' }))).toBe(
      '/tmp/xdg/opencode/opencode.json',
    )
  })

  it('honours an absolute OPENCODE_CONFIG as the user settings file', () => {
    const h = home()
    expect(opencode.settingsFile('user', context(h, { OPENCODE_CONFIG: '/tmp/custom.json' }))).toBe(
      '/tmp/custom.json',
    )
  })
})

describe('opencode hasRule', () => {
  it('reads a JSONC file with comments and trailing commas', () => {
    const text = `{\n  // allow wl\n  "permissions": [\n    { "action": "shell", "resource": "wl *", "effect": "allow" },\n  ],\n}`
    expect(opencode.hasRule(text)).toBe(true)
  })

  it('recognises the v1 permission object pattern', () => {
    expect(opencode.hasRule('{"permission":{"bash":{"wl *":"allow"}}}')).toBe(true)
    expect(opencode.hasRule('{"permission":{"bash":{"wl status *":"allow"}}}')).toBe(false)
  })

  it('does not accept a rule for one subcommand or a deny', () => {
    expect(
      opencode.hasRule(
        '{"permissions":[{"action":"shell","resource":"wl status *","effect":"allow"}]}',
      ),
    ).toBe(false)
    expect(
      opencode.hasRule('{"permissions":[{"action":"shell","resource":"wl *","effect":"deny"}]}'),
    ).toBe(false)
  })

  it('never throws on malformed text', () => {
    expect(() => opencode.hasRule('{ broken')).not.toThrow()
    expect(opencode.hasRule('{ broken')).toBe(false)
  })

  it('rejects a matching rule buried in invalid text, a bare command, and a later deny', () => {
    const allow = '{"action":"shell","resource":"wl *","effect":"allow"}'
    expect(opencode.hasRule(allow)).toBe(false)
    expect(opencode.hasRule(`{"permissions":[${allow}] BROKEN}`)).toBe(false)
    expect(opencode.hasRule(`{"permissions":[${allow.replace('wl *', 'wl')}]}`)).toBe(false)
    expect(
      opencode.hasRule(
        `{"permissions":[${allow},{"action":"shell","resource":"wl pr *","effect":"deny"}]}`,
      ),
    ).toBe(false)
  })
})

describe('opencode sessions (v2 tables)', () => {
  it('reads messages, tool results, split responses and child sessions', async () => {
    const h = home()
    const dbPath = join(h.home, '.local', 'share', 'opencode', 'opencode.db')
    database(
      dbPath,
      `
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
        seq INTEGER NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);
      INSERT INTO session_v2 VALUES ('main-1', NULL, '${h.repo}');
      INSERT INTO session_v2 VALUES ('child-1', 'main-1', '${h.repo}');
      INSERT INTO session_message VALUES
        ('m1', 'main-1', 'user', 1, ${at(2)},
         '{"time":{"created":${at(2)}},"text":"@wl-plan Trim names"}'),
        ('m2', 'main-1', 'assistant', 2, ${at(3)},
         '{"time":{"created":${at(3)}},"tokens":{"input":10,"output":3,"reasoning":2,"cache":{"read":4,"write":1}},"content":[{"type":"tool","id":"c1","name":"shell","state":{"status":"completed","input":{},"content":[{"type":"text","text":"ok"}]},"time":{"created":${at(3)},"completed":${at(4)}}},{"type":"text","text":"Done.","time":{"created":${at(5)}}}]}'),
        ('m3', 'child-1', 'user', 1, ${at(6)},
         '{"time":{"created":${at(6)}},"text":"You are a subagent spawned by another session. Work."}'),
        ('m4', 'child-1', 'assistant', 2, ${at(7)},
         '{"time":{"created":${at(7)}},"tokens":{"input":1,"output":1,"reasoning":0,"cache":{"read":0,"write":0}},"content":[{"type":"text","text":"Child done.","time":{"created":${at(7)}}}]}');
    `,
    )
    const entries = opencode.readSession?.('main-1', context(h))
    expect(entries?.filter((entry) => entry.role === 'person')).toMatchObject([
      { at: iso(2), role: 'person', skill: 'wl-plan' },
    ])
    const bySecond = (second: number) => entries?.find((entry) => entry.at === iso(second))
    expect(bySecond(3)).toMatchObject({ role: 'agent', toolCalls: 1 })
    expect(bySecond(4)?.role).toBe('other')
    expect(bySecond(5)?.message).toBe(bySecond(3)?.message)
    // Reasoning folds into output, and the one response's usage counts on a single entry.
    expect(bySecond(3)?.usage).toEqual({ input: 10, output: 5, cacheRead: 4, cacheWrite: 1 })
    expect(entries?.filter((entry) => entry.usage && entry.at < iso(6))).toHaveLength(1)
    expect(bySecond(6)).toMatchObject({ role: 'other', subagent: true, subagentId: 'child-1' })
    expect(bySecond(7)).toMatchObject({ role: 'agent', subagent: true, subagentId: 'child-1' })
    expect(opencode.findSessions?.(h.repo, new Date(at(0)), new Date(at(10)), context(h))).toEqual([
      'main-1',
    ])
    expect(
      opencode.findSessions?.(h.repo, new Date(at(600)), new Date(at(700)), context(h)),
    ).toEqual([])
    await checkCost(h, 'main-1', 6)
  })

  it('resolves OPENCODE_DB and never throws on a missing or malformed database', () => {
    const h = home()
    const custom = join(h.root, 'custom.db')
    database(
      custom,
      `
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
        seq INTEGER NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);
      INSERT INTO session_v2 VALUES ('db-1', NULL, '${h.repo}');
      INSERT INTO session_message VALUES
        ('m1', 'db-1', 'assistant', 1, ${at(1)},
         '{"time":{"created":${at(1)}},"tokens":{"input":1,"output":1,"reasoning":0,"cache":{"read":0,"write":0}},"content":[{"type":"text","text":"Hi.","time":{"created":${at(1)}}}]}');
    `,
    )
    expect(
      opencode.readSession?.('db-1', context(h, { OPENCODE_DB: custom }))?.some((e) => e.usage),
    ).toBe(true)
    expect(opencode.readSession?.('db-1', context(h, { OPENCODE_DB: ':memory:' }))).toBeNull()
    expect(opencode.readSession?.('nope', context(h))).toBeNull()
    writeFileSync(join(h.root, 'bad.db'), 'not a database')
    expect(() =>
      opencode.readSession?.('db-1', context(h, { OPENCODE_DB: join(h.root, 'bad.db') })),
    ).not.toThrow()
    expect(
      opencode.readSession?.('db-1', context(h, { OPENCODE_DB: join(h.root, 'bad.db') })),
    ).toBeNull()
  })
})

describe('opencode sessions (v1 tables)', () => {
  it('reads message and part rows, including compaction as other', async () => {
    const h = home()
    const dbPath = join(h.home, '.local', 'share', 'opencode', 'opencode.db')
    database(
      dbPath,
      `
      CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT NOT NULL, session_id TEXT NOT NULL,
        time_created INTEGER NOT NULL, data TEXT NOT NULL);
      INSERT INTO session VALUES ('v1-main', NULL, '${h.repo}');
      INSERT INTO session VALUES ('v1-child', 'v1-main', '${h.repo}');
      INSERT INTO message VALUES
        ('um1', 'v1-main', ${at(2)}, '{"role":"user","time":{"created":${at(2)}}}'),
        ('am1', 'v1-main', ${at(3)}, '{"role":"assistant","time":{"created":${at(3)}},"tokens":{"input":7,"output":2,"reasoning":1,"cache":{"read":0,"write":0}}}'),
        ('um2', 'v1-child', ${at(6)}, '{"role":"user","time":{"created":${at(6)}}}'),
        ('am2', 'v1-child', ${at(7)}, '{"role":"assistant","time":{"created":${at(7)}},"tokens":{"input":1,"output":1,"reasoning":0,"cache":{"read":0,"write":0}}}');
      INSERT INTO part VALUES
        ('p1', 'um1', 'v1-main', ${at(2)}, '{"type":"text","text":"@wl-plan Trim names"}'),
        ('p2', 'am1', 'v1-main', ${at(3)}, '{"type":"tool","tool":"read","callID":"c1","state":{"status":"completed","input":{},"time":{"start":${at(3)},"end":${at(4)}}}}'),
        ('p3', 'am1', 'v1-main', ${at(5)}, '{"type":"text","text":"Done."}'),
        ('p4', 'am1', 'v1-main', ${at(8)}, '{"type":"compaction","auto":true}'),
        ('p5', 'um2', 'v1-child', ${at(6)}, '{"type":"text","text":"Work on this child task."}'),
        ('p6', 'am2', 'v1-child', ${at(7)}, '{"type":"text","text":"Child done."}');
    `,
    )
    const entries = opencode.readSession?.('v1-main', context(h))
    expect(entries?.filter((entry) => entry.role === 'person')).toMatchObject([
      { at: iso(2), role: 'person', skill: 'wl-plan' },
    ])
    const bySecond = (second: number) => entries?.find((entry) => entry.at === iso(second))
    expect(bySecond(3)).toMatchObject({ role: 'agent', toolCalls: 1 })
    expect(bySecond(3)?.usage).toEqual({ input: 7, output: 3, cacheRead: 0, cacheWrite: 0 })
    expect(bySecond(4)?.role).toBe('other')
    expect(bySecond(5)?.message).toBe(bySecond(3)?.message)
    expect(bySecond(6)).toMatchObject({ role: 'other', subagent: true, subagentId: 'v1-child' })
    expect(bySecond(8)?.role).toBe('other')
    expect(opencode.findSessions?.(h.repo, new Date(at(0)), new Date(at(10)), context(h))).toEqual([
      'v1-main',
    ])
    await checkCost(h, 'v1-main', 4)
  })
})

describe('opencode question answers (#275)', () => {
  const question = (status: string, extra: string) =>
    `{"time":{"created":${at(3)}},"tokens":{"input":1,"output":1,"reasoning":0,"cache":{"read":0,"write":0}},"content":[{"type":"tool","id":"q1","name":"question","state":{"status":"${status}","input":{}${extra}},"time":{"created":${at(3)},"completed":${at(4)}}}]}`
  it.each([
    ['answered', question('completed', ',"metadata":{"answers":[["Keep"]]}'), true],
    ['left empty', question('completed', ',"metadata":{"answers":[[]]}'), false],
    ['not asked', question('error', ',"error":{"type":"tool.execution"}'), false],
  ])('marks a question %s', (_name, data, answered) => {
    const h = home()
    const dbPath = join(h.home, '.local', 'share', 'opencode', 'opencode.db')
    database(
      dbPath,
      `
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
        seq INTEGER NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);
      INSERT INTO session_v2 VALUES ('main-1', NULL, '${h.repo}');
      INSERT INTO session_message VALUES ('m1', 'main-1', 'assistant', 1, ${at(3)}, '${data}');
      `,
    )
    const entries = opencode.readSession?.('main-1', context(h)) ?? []
    expect(entries.some((entry) => entry.answer)).toBe(answered)
  })
})
