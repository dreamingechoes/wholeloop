// The words for what keeps an attempt from being about the files of the commit (#703): files that changed
// while the checks ran, and files that Git leaves out. Apart, because the record shows them later too.
import type { Value } from '../contracts/schema.js'
import type { ignoredFiles } from '../contracts/shared.js'

export type IgnoredFiles = Value<typeof ignoredFiles>

interface Exact {
  rewrites?: string[]
  ignored?: IgnoredFiles
}

const SHOWN = 5
export const namedFiles = (files: readonly string[], count = files.length) =>
  count > SHOWN
    ? `${files.slice(0, SHOWN).join(', ')} and ${count - Math.min(files.length, SHOWN)} more`
    : files.join(', ')

const they = (count: number, one: string, many: string) => (count === 1 ? one : many)

export const againLine = (files: readonly string[]) =>
  `${namedFiles(files)} changed while the checks ran, so they run again.`

export const rewritesLine = (files: readonly string[]) =>
  `The checks write ${namedFiles(files)} again each time, and rewritten-files says that it does not count.`

export const unsettledText = (files: readonly string[]) =>
  `${namedFiles(files)} changed again while the checks ran, so nothing says that these files passed.`

export const unsettledNext = (files: readonly string[]) =>
  `wait until nothing writes in this checkout, and check again. When a check writes ${they(files.length, 'it', 'them')} differently each time, the person can say that it does not count with wl config set rewritten-files "${files.slice(0, SHOWN).join(',')}".`

export function ignoredLine({ files, count, needed, reason }: IgnoredFiles): string {
  const named = namedFiles(files, count)
  return needed
    ? `Git ignores ${named}, so the commit would not have ${they(count, 'it', 'them')}, and the checks fail without ${they(count, 'it', 'them')}.`
    : `Git ignores ${named}, new since the build started. Whether the change needs ${they(count, 'it', 'them')} is not known: ${reason ?? 'the checks do not pass in a clean copy with them either'}.`
}

/** What somebody who reads the change has to know, although it passed. */
export const exactLines = ({ rewrites = [], ignored }: Exact) => [
  ...(rewrites.length ? [rewritesLine(rewrites)] : []),
  ...(ignored ? [ignoredLine(ignored)] : []),
]

export const IGNORED_NEXT =
  'Correct .gitignore, or put what the change needs where Git does not ignore it.'
