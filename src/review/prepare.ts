// Every review starts from the same folder: the pinned change, its intent and the commits. A person's
// review and the one of a headless build differ only in where those come from.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { git } from '../shared/git.js'
import type { ReviewSession } from '../state/reviews.js'
import { newRunId } from '../state/store.js'
import { openWorkFolder } from '../workspace/paths.js'
import { reviewDiff } from './target.js'

/** The findings as a list with their places. */
export const findingLines = (findings: ReviewSession['findings']) =>
  findings.map(({ file, line, note }) => `- ${file}:${line} — ${note}`)

/** Write the folder of a review and return its record. It does not store the record. */
export function prepareReview(
  root: string,
  {
    description,
    ...given
  }: Omit<ReviewSession, 'id' | 'folder' | 'started' | 'findings'> & { description: string },
  /** A review that was cut short starts again under its own id. */
  id = newRunId('review'),
): ReviewSession {
  const diff = reviewDiff(root, given.base, given.head)
  const folder = openWorkFolder(root, id)
  writeFileSync(join(folder, 'change.diff'), diff)
  writeFileSync(join(folder, 'description.md'), `${description.trim()}\n`)
  writeFileSync(
    join(folder, 'commits.txt'),
    `${git(root, ['log', '--oneline', `${given.base}..${given.head}`])}\n`,
  )
  return { ...given, id, folder, started: new Date().toISOString(), findings: [] }
}
