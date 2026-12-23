// Every review starts from the same folder: the pinned change, its intent and the commits. A person's
// review and the one of a headless build differ only in where those come from.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { workDir } from '../plan/workspace.js'
import { git } from '../shared/git.js'
import type { ReviewSession } from '../state/reviews.js'
import { newRunId } from '../state/store.js'
import { reviewDiff } from './target.js'

export const findingLines = (findings: ReviewSession['findings']) =>
  findings.map(({ file, line, note }) => `- ${file}:${line} — ${note}`)

export function prepareReview(
  root: string,
  {
    description,
    ...given
  }: Omit<ReviewSession, 'id' | 'folder' | 'started' | 'findings'> & { description: string },
  /** A review that was cut short starts again under its own id. */
  id = newRunId('review'),
): ReviewSession {
  const folder = join(workDir(root), id)
  const diff = reviewDiff(root, given.base, given.head)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'change.diff'), diff)
  writeFileSync(join(folder, 'description.md'), `${description.trim()}\n`)
  writeFileSync(
    join(folder, 'commits.txt'),
    `${git(root, ['log', '--oneline', `${given.base}..${given.head}`])}\n`,
  )
  return { ...given, id, folder, started: new Date().toISOString(), findings: [] }
}
