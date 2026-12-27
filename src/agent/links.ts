// A link that an environment leaves in its checkout can name a file that only this machine has (#609). wl
// reads that checkout here, so it looks for such links before it does.
import { lstatSync, readdirSync, readlinkSync, rmSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { git } from '../shared/git.js'
import { WORK_DIR } from '../workspace/paths.js'

function* links(folder: string): Generator<string> {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isSymbolicLink()) yield path
    else if (entry.isDirectory()) yield* links(path)
  }
}

// Git ignores the work folder. While a turn runs it holds copies, and no link belongs in them.
const workLinks = (work: string) => {
  const folder = join(work, WORK_DIR)
  const found = lstatSync(folder, { throwIfNoEntry: false })
  return found?.isSymbolicLink() ? [folder] : found?.isDirectory() ? [...links(folder)] : []
}

/** Takes them out before wl copies what the turn wrote there. */
export function dropWorkLinks(work: string) {
  for (const link of workLinks(work)) rmSync(link, { force: true })
}

/** The first changed or new link that leads out of the checkout, by its path in it. */
export function strayLink(work: string): string | undefined {
  const listed = git(work, ['ls-files', '-z', '--modified', '--others', '--exclude-standard'])
  const changed = listed
    .split('\0')
    .filter(Boolean)
    .map((name) => join(work, name))
    .filter((path) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
  const stray = [...changed, ...workLinks(work)].find((path) => {
    // As text, because the file that it names may not exist yet. A link to a link stays inside when
    // each one does.
    const target = resolve(dirname(path), readlinkSync(path))
    return target !== work && !target.startsWith(work + sep)
  })
  return stray?.slice(work.length + 1)
}
