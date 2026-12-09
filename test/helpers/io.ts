// An in-memory Io for running commands in tests without the real process.

import { delimiter, dirname, join } from 'node:path'
import type { Io } from '../../src/cli/io.js'
import { tempDir } from './temp.js'

export interface MemoryIo extends Io {
  stdout: string[]
  stderr: string[]
}

const fixtureHome = tempDir('wl-clients-')
const fixtureClients = {
  HOME: fixtureHome,
  CLAUDE_CONFIG_DIR: join(fixtureHome, 'claude'),
  CODEX_HOME: join(fixtureHome, 'codex'),
}

export function isolatedClientEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...fixtureClients,
    // A package-manager shim can rely on the real home. Use the running Node installation.
    PATH: [dirname(process.execPath), process.env.PATH].filter(Boolean).join(delimiter),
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
