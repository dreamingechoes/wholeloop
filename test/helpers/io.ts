// An in-memory Io for running commands in tests without the real process.
import type { Io } from '../../src/cli/io.js'

export interface MemoryIo extends Io {
  stdout: string[]
  stderr: string[]
}

export function memoryIo(cwd = process.cwd(), env: NodeJS.ProcessEnv = {}): MemoryIo {
  const stdout: string[] = []
  const stderr: string[] = []
  return {
    cwd,
    env,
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
