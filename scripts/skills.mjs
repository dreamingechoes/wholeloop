// Reads every skill so the build and the tests can embed them in the binary: installation then
// never depends on finding the skills folder on disk, and always matches the binary's version.
// A skill is its folder: SKILL.md plus any guides under references/ (#35).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

function filesIn(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) =>
      entry.isDirectory() ? filesIn(join(dir, entry.name)) : [join(dir, entry.name)],
    )
}

/** The guides that come with wl: a folder for each one, with a file for each step (#583). */
export function readGuides(root) {
  const dir = join(root, 'guides')
  return Object.fromEntries(
    readdirSync(dir)
      .sort()
      .map((name) => [
        name,
        Object.fromEntries(
          readdirSync(join(dir, name))
            .filter((file) => file.endsWith('.md'))
            .sort()
            .map((file) => [file.slice(0, -3), readFileSync(join(dir, name, file), 'utf8')]),
        ),
      ]),
  )
}

export function readSkills(root) {
  const dir = join(root, 'skills')
  return Object.fromEntries(
    readdirSync(dir)
      .sort()
      .map((name) => {
        const skill = join(dir, name)
        // Paths use forward slashes whatever the platform, as the install record stores them.
        const files = filesIn(skill).map((file) => [
          relative(skill, file).split(sep).join('/'),
          readFileSync(file, 'utf8'),
        ])
        return [name, Object.fromEntries(files)]
      }),
  )
}
