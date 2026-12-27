// Every event wl records says which client session it ran in, when an adapter recognises one (#129).
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectSession } from '../../src/agent/session.js'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

/** The events of the one run in a fresh store, after wl plan start with the given environment. */
async function events(extra: NodeJS.ProcessEnv) {
  const store = tempDir()
  const repo = tempRepo()
  // Only what wl needs, so the session of whatever runs the tests does not leak in.
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, WHOLELOOP_HOME: store, ...extra }
  expect(await run(['plan', 'start', 'trim-names', 'Trim names'], memoryIo(repo, env))).toBe(0)
  const id = findRun(store, repo, 'trim-names')?.id ?? ''
  return readFileSync(join(store, 'runs', id, 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}

describe('the client session on events', () => {
  it('is recorded inside a Claude Code session', async () => {
    const [started] = await events({ CLAUDE_CODE_SESSION_ID: 'b0837444-session' })
    expect(started.session).toEqual({ client: 'claude', id: 'b0837444-session' })
  })

  it('is left out elsewhere', async () => {
    const [started] = await events({})
    expect(started).not.toHaveProperty('session')
  })

  it('is detected by asking each adapter', () => {
    expect(detectSession({ CLAUDE_CODE_SESSION_ID: 'x' })).toEqual({ client: 'claude', id: 'x' })
    expect(detectSession({ CLAUDE_CODE_SESSION_ID: '' })).toBeNull()
    expect(detectSession({ CODEX_THREAD_ID: 'thread-1' })).toEqual({
      client: 'codex',
      id: 'thread-1',
    })
    expect(detectSession({ CODEX_THREAD_ID: '', CLAUDE_CODE_SESSION_ID: '' })).toBeNull()
  })

  it('records a Codex thread and lets doctor name the detected client', async () => {
    const [started] = await events({ CODEX_THREAD_ID: 'thread-1' })
    expect(started.session).toEqual({ client: 'codex', id: 'thread-1' })
    const io = memoryIo(tempRepo(), {
      HOME: tempDir(),
      WHOLELOOP_HOME: tempDir(),
      CODEX_THREAD_ID: 'thread-1',
    })
    await run(['doctor', '--all'], io)
    expect(io.stdout.join('\n').split('\n')).toContain('Session: codex thread-1 (session variable)')
  })

  it('offers the active client’s guidance override before the shared file', async () => {
    const repo = tempRepo({
      'AGENTS.md': 'Shared guidance.',
      'AGENTS.override.md': 'Client override.',
    })
    const out = memoryIo(repo, { WHOLELOOP_HOME: tempDir(), CODEX_THREAD_ID: 'thread-1' })
    expect(await run(['plan', 'start', 'trim-names', 'Trim names'], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain('Rules: AGENTS.override.md')
  })
})

function nestedClients(nearest: string, outer: string): NodeJS.ProcessEnv {
  const bin = tempDir('wl-processes-')
  writeFileSync(
    join(bin, 'ps'),
    `#!/bin/sh
case "$6" in
  ${process.ppid}) printf '49001 /bin/sh\\n' ;;
  49001) printf '49002 ${nearest}\\n' ;;
  49002) printf '1 ${outer}\\n' ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 },
  )
  return {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    CLAUDE_CODE_SESSION_ID: 'outer-claude',
    CODEX_THREAD_ID: 'inner-codex',
  }
}

describe('nested client sessions', () => {
  it.each([
    ['/path/to/codex', 'claude', { client: 'codex', id: 'inner-codex' }],
    ['claude', '/path/to/codex', { client: 'claude', id: 'outer-claude' }],
    ['node', 'terminal', null],
  ])('records the nearest recognised ancestor in %s, then %s', async (nearest, outer, session) => {
    const [started] = await events(nestedClients(nearest, outer))
    if (session) expect(started.session).toEqual(session)
    else expect(started).not.toHaveProperty('session')
  })

  it('explains which session variable won and which was ignored', async () => {
    const repo = tempRepo()
    const env = {
      ...nestedClients('codex', 'claude'),
      HOME: tempDir(),
      WHOLELOOP_HOME: tempDir(),
    }
    const human = memoryIo(repo, env)
    await run(['doctor', '--all'], human)
    expect(
      human.stdout
        .join('\n')
        .split('\n')
        .filter((line) => /^(Session|Ignored):/.test(line)),
    ).toEqual([
      'Session: codex inner-codex (nearest client process)',
      'Ignored: claude outer-claude (CLAUDE_CODE_SESSION_ID)',
    ])
    const json = memoryIo(repo, env)
    await run(['doctor', '--json'], json)
    expect(JSON.parse(json.stdout.join('\n')).session).toEqual({
      client: 'codex',
      id: 'inner-codex',
      reason: 'nearest client process',
      ignored: [{ client: 'claude', id: 'outer-claude', variables: ['CLAUDE_CODE_SESSION_ID'] }],
    })
  })
})
