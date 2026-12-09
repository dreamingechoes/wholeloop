// Every event wl records says which client session it ran in, when an adapter recognises one (#129).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { detectSession } from '../../src/cli/session.js'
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
    await run(['doctor'], io)
    expect(io.stdout.join('\n')).toContain('Detected client: Codex.')
  })

  it('offers the active client’s guidance override before the shared file', async () => {
    const repo = tempRepo({
      'AGENTS.md': 'Shared guidance.',
      'AGENTS.override.md': 'Client override.',
    })
    const out = memoryIo(repo, { WHOLELOOP_HOME: tempDir(), CODEX_THREAD_ID: 'thread-1' })
    expect(await run(['plan', 'start', 'trim-names', 'Trim names'], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain('Guidance: AGENTS.override.md')
  })
})
