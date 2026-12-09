// Read ancestors on macOS and Linux without relying on process arguments or a full process list.
import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'

export function* ancestorNames(env: NodeJS.ProcessEnv): Generator<string> {
  let pid = process.ppid
  for (let depth = 0; depth < 20 && pid > 0; depth += 1) {
    try {
      const row = execFileSync('ps', ['-o', 'ppid=', '-o', 'comm=', '-p', String(pid)], {
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      const match = /^(\d+)\s+(.+)$/.exec(row.trim())
      if (!match?.[2]) return
      yield basename(match[2])
      const parent = Number(match[1])
      if (parent === pid) return
      pid = parent
    } catch {
      // The process may have exited or may not be visible from this shell.
      return
    }
  }
}
