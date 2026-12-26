// The files that a commit has in the folder of wl. Every turn asks for its settings, its guides and
// its angles, and a commit never changes, so Git answers once for each and not three times a turn.
import { git } from './git.js'

const FOLDER = '.wholeloop'
/** A factory works for days and sees many commits, and only the last ones are asked for again. */
const KEPT = 200
const known = new Map<string, string>()

/** A branch or HEAD can move, so only the full name of a commit is remembered. */
function once(commit: string, about: string, read: () => string): string {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit)) return read()
  const key = `${commit}:${about}`
  const found = known.get(key) ?? read()
  known.delete(key)
  known.set(key, found)
  if (known.size > KEPT) known.delete(known.keys().next().value ?? key)
  return found
}

/** The files of a folder inside `.wholeloop`, from the top of the repository. */
export function filesAt(root: string, commit: string, folder = FOLDER): string[] {
  const listed = once(commit, '', () =>
    git(root, ['ls-tree', '-r', '-z', '--name-only', '--full-tree', commit, '--', FOLDER]),
  )
  return listed.split('\0').filter((file) => file.startsWith(`${folder}/`))
}

/** The text of one of them, or null when the commit does not have it. */
export const fileAt = (root: string, commit: string, file: string): string | null =>
  filesAt(root, commit).includes(file)
    ? once(commit, file, () => git(root, ['show', `${commit}:${file}`]))
    : null
