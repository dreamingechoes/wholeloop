// The files of a change with the ids that Git gives them (#685). Another clone has the same ids for the
// same content, so whoever gets the page can compare without the records of wl.
import { git } from '../../shared/git.js'
import type { ProofFile } from './report.js'

const STATUS = { A: 'added', M: 'modified', D: 'deleted', T: 'type changed' } as const
const NONE = /^0+$/

/**
 * Each file with its ids before and after. A file that was not there has null, and a binary one has
 * no lines.
 */
export function proofFiles(root: string, from: string, to: string): ProofFile[] {
  const args = ['diff', '--raw', '--numstat', '--no-abbrev', '--no-renames', '-z', from, to]
  const fields = git(root, args).split('\0').filter(Boolean)
  const counts = new Map<string, [number | null, number | null]>()
  const found: Omit<ProofFile, 'added' | 'removed'>[] = []
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index] ?? ''
    // With -z, a raw line has its path in the next field, and a count has it in its own.
    const raw = /^:\d+ \d+ ([\da-f]+) ([\da-f]+) ([AMDT])\d*$/.exec(field)
    if (raw) {
      index += 1
      const id = (value = '') => (NONE.test(value) ? null : value)
      found.push({
        path: fields[index] ?? '',
        status: STATUS[raw[3] as keyof typeof STATUS],
        before: id(raw[1]),
        after: id(raw[2]),
      })
      continue
    }
    const count = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(field)
    // A binary file has no lines to count.
    const lines = (value = '-') => (value === '-' ? null : Number(value))
    if (count) counts.set(count[3] ?? '', [lines(count[1]), lines(count[2])])
  }
  return found.map((file) => {
    const [added = null, removed = null] = counts.get(file.path) ?? []
    return { ...file, added, removed }
  })
}
