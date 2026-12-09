// An in-memory Io for running commands in tests without the real process.

import { join } from 'node:path'
import type { Io } from '../../src/cli/io.js'
import { tempDir } from './temp.js'

export interface MemoryIo extends Io {
  stdout: string[]
  stderr: string[]
}

const fixtureHome = tempDir('wl-clients-')
const fixtureClients = {
  CLAUDE_CONFIG_DIR: join(fixtureHome, 'claude'),
  CODEX_HOME: join(fixtureHome, 'codex'),
}

export function isolatedClientEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...fixtureClients,
    CLAUDE_CODE_SESSION_ID: undefined,
    CODEX_THREAD_ID: undefined,
  }
}

export function memoryIo(cwd = process.cwd(), env: NodeJS.ProcessEnv = {}): MemoryIo {
  const stdout: string[] = []
  const stderr: string[] = []
  return {
    cwd,
    env: env.HOME ? env : { ...fixtureClients, ...env },
    stdout,
    stderr,
    out: (text) => {
      stdout.push(text)
    },
    err: (text) => {
      stderr.push(text)
    },
  }
}
