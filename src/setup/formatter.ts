// A commit hook that reformats files stops the commit and costs a second check (#259). A project
// that has such a hook and a known formatter, but no format script, needs the command named (#483).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findHook } from '../build/hooks.js'

const FORMATTERS: [dependency: string, command: string][] = [
  ['@biomejs/biome', 'npx biome format --write .'],
  ['prettier', 'npx prettier --write .'],
  ['oxfmt', 'npx oxfmt'],
  ['dprint', 'npx dprint fmt'],
]

/** The command to propose with its reason, or null when no commit would stop because of it. */
export function formatterCommand(root: string): { command: string; reason: string } | null {
  let dependencies: Record<string, unknown>
  try {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    dependencies = { ...manifest.dependencies, ...manifest.devDependencies }
  } catch {
    return null
  }
  const found = FORMATTERS.find(([name]) => Object.hasOwn(dependencies, name))
  return found && findHook(root, 'pre-commit')
    ? { command: found[1], reason: `a pre-commit hook runs here, and ${found[0]} is installed` }
    : null
}
