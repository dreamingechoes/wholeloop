// Read ancestors on macOS and Linux without relying on process arguments or a full process list.
import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'
import { program } from './program.js'

interface Ancestor {
  name: string
  parent: number
}

function processRow(pid: number, env: NodeJS.ProcessEnv): Ancestor | null {
  try {
    const row = execFileSync(
      program('ps', env),
      ['-o', 'ppid=', '-o', 'comm=', '-p', String(pid)],
      {
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    )
    const match = /^(\d+)\s+(.+)$/.exec(row.trim())
    return match?.[2] ? { name: basename(match[2]), parent: Number(match[1]) } : null
  } catch {
    // The process may have exited or may not be visible from this shell.
    return null
  }
}

// One command asks several times who started it. Its parents keep their names while it runs.
const rows = new Map<string, Ancestor | null>()
/** Called when a command starts, because a process can run more than one. */
export const forgetAncestors = (): void => rows.clear()

/**
 * The programs that started this one, the nearest first. It ends early when a process cannot be
 * read, so not finding a name does not prove that it is not there.
 */
export function* ancestorNames(env: NodeJS.ProcessEnv): Generator<string> {
  let pid = process.ppid
  for (let depth = 0; depth < 20 && pid > 0; depth += 1) {
    const key = `${pid} ${env.PATH}`
    if (!rows.has(key)) rows.set(key, processRow(pid, env))
    const row = rows.get(key)
    if (!row) return
    yield row.name
    if (row.parent === pid) return
    pid = row.parent
  }
}
