// An in-memory Io for running commands in tests without the real process.

import { mkdirSync, rmSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import type { Io } from '../../src/shared/io.js'
import { lastingDir } from './temp.js'

/** Somebody at their own terminal, who says yes to what they read. A case without one takes it away. */
const yes = async () => 'y'

export interface MemoryIo extends Io {
  stdout: string[]
  stderr: string[]
}

/** Every text that a command printed in this file, for the check of how it looks in a terminal. */
const printed = new Set<string>()
export function takePrinted(): string[] {
  const texts = [...printed]
  printed.clear()
  return texts
}

const fixtureHome = lastingDir('wl-clients-')
/** A prepared fixture remembers this path, so each file finds it there, and empty. */
export function emptyClientHome(): void {
  rmSync(fixtureHome, { recursive: true, force: true })
  mkdirSync(fixtureHome)
}

function fixtureClients(home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { HOME: home }
  for (const { environment } of Object.values(ADAPTERS)) {
    for (const name of environment.configVariables) env[name] = join(home, name.toLowerCase())
    for (const name of environment.sessionVariables) env[name] = undefined
  }
  return env
}

export function isolatedClientEnv(inherited = process.env): NodeJS.ProcessEnv {
  return {
    ...inherited,
    ...fixtureClients(fixtureHome),
    // A package-manager shim can rely on the real home. Use the running Node installation.
    // Before it comes the one that runs the same small check only once (test/fixtures/node-once.sh).
    PATH: [process.env.WHOLELOOP_TEST_COMMANDS, dirname(process.execPath), inherited.PATH]
      .filter(Boolean)
      .join(delimiter),
  }
}

export function memoryIo(cwd = process.cwd(), env: NodeJS.ProcessEnv = {}): MemoryIo {
  const stdout: string[] = []
  const stderr: string[] = []
  return {
    cwd,
    env: env.HOME ? env : { PATH: process.env.PATH, ...fixtureClients(fixtureHome), ...env },
    stdout,
    stderr,
    program: resolve('dist/wl.mjs'),
    confirm: yes,
    out: (text) => {
      stdout.push(text)
      printed.add(text)
    },
    err: (text) => {
      stderr.push(text)
      printed.add(text)
    },
  }
}
