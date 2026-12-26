// A code host that is only a folder, for an invented project without an account and a network (#622).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { standIn, writeProgram } from '../shared/stand-ins.js'

/**
 * Writes the command of the host in a folder of programs, and gives its pull request to read or change.
 * `options` are the ones of Node.js that it starts with, as when the trial gives it another clock.
 */
export function standInHost(bin: string, options: readonly string[] = []) {
  const file = join(bin, 'pull.json')
  const program = join(bin, 'host.cjs')
  writeFileSync(program, standIn('host.cjs'))
  writeProgram(bin, 'gh', [...options, program])
  return (change?: Record<string, unknown>): Record<string, unknown> => {
    const now = { ...JSON.parse(readFileSync(file, 'utf8')), ...change }
    if (change) writeFileSync(file, JSON.stringify(now))
    return now
  }
}
