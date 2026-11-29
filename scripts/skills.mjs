// Reads every skill so the build and the tests can embed them in the binary: installation then
// never depends on finding the skills folder on disk, and always matches the binary's version.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function readSkills(root) {
  const dir = join(root, 'skills')
  return Object.fromEntries(
    readdirSync(dir)
      .sort()
      .map((name) => [name, readFileSync(join(dir, name, 'SKILL.md'), 'utf8')]),
  )
}
