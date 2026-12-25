// The goal as its document says it now, which counts only once the person agrees it (#605).
import { existsSync, readFileSync } from 'node:fs'
import { resolveBindings } from '../integrations/bindings.js'
import { goalPath } from '../plan/workspace.js'
import type { GoalState } from '../state/goals.js'
import { readRunFile } from '../state/store.js'
import { changedTerms, readGoal } from './document.js'
import { measureFiles } from './measure-files.js'

/** The terms as they are written now, or what keeps them from being any. */
export function written(
  { root, store }: { root: string; store: string },
  slug: string,
  now: number,
  commit: string,
) {
  const file = goalPath(root, slug)
  if (!existsSync(file)) return null
  const text = readFileSync(file, 'utf8')
  const { terms, problems } = readGoal(text, resolveBindings(root, store), now)
  if (!terms) return { text, terms, problems }
  const files = measureFiles(root, commit, terms)
  return { text, terms: files.length ? { ...terms, files } : terms, problems }
}

/** What somebody edited in the document since the person agreed it, with the text that does so. */
export function editedGoal(
  { root, store }: { root: string; store: string },
  { id, slug, agreed }: GoalState,
  now: number,
): { parts: string[]; text: string } | null {
  const file = goalPath(root, slug)
  if (!agreed || !existsSync(file)) return null
  const text = readFileSync(file, 'utf8')
  if (text === readRunFile(store, id, 'goal.md')) return null
  const { terms } = readGoal(text, resolveBindings(root, store), now)
  const { files } = agreed.terms
  const parts = terms
    ? changedTerms(agreed.terms, files ? { ...terms, files } : terms)
    : ['something that wl cannot read any more']
  return parts.length ? { parts, text } : null
}
