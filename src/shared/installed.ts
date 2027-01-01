// Which wl works here: the version that a record names, and whether the program of the PATH can change
// under the person who installed it.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { VERSION } from '../version.js'

/** The version as words inside a sentence, also for a record that does not have it. */
export const versionWords = (version: string | undefined) =>
  version ? `wl ${version}` : 'a version of wl that was not recorded'

/**
 * The clone that a program belongs to, or null for one that was installed from a package. A link of
 * npm leads to the files that the clone builds, so each build changes what the person runs.
 */
export function cloneOf(program: string): string | null {
  try {
    const folder = dirname(dirname(realpathSync(program)))
    return ['.git', 'package.json'].every((name) => existsSync(join(folder, name))) ? folder : null
  } catch {
    return null
  }
}

const folderOf = (program: string) => dirname(realpathSync(program))

/** Cheap to ask several times a second, which reading the program is not. */
const marksOf = (program: string) =>
  ['wl.mjs', 'core.mjs']
    .map((name) => {
      const file = join(folderOf(program), name)
      const { ino, size, mtimeMs } = statSync(file)
      return `${file} ${ino} ${size} ${mtimeMs}`
    })
    .join('\n')

const printOf = (program: string) =>
  ['wl.mjs', 'core.mjs']
    .map((name) =>
      createHash('sha256')
        .update(readFileSync(join(folderOf(program), name)))
        .digest('hex'),
    )
    .join(' ')

/**
 * Looks at an installed wl from now on, and says it once there is another one in its place. The
 * content decides, because two builds of a clone have the same version. While the files are being
 * replaced, or when they are gone, it says nothing: this process has all of its own in memory.
 */
export function updatesOf(program: string): () => string | undefined {
  let marks: string
  let print: string
  try {
    marks = marksOf(program)
    print = printOf(program)
  } catch {
    return () => undefined
  }
  return () => {
    try {
      const found = marksOf(program)
      if (found === marks) return undefined
      if (printOf(program) === print) {
        marks = found
        return undefined
      }
      const { version } = JSON.parse(
        readFileSync(join(dirname(folderOf(program)), 'package.json'), 'utf8'),
      )
      return version === VERSION
        ? `wl ${VERSION} was built again.`
        : `wl ${VERSION} was replaced by wl ${version}.`
    } catch {
      return undefined
    }
  }
}
