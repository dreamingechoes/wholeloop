// How the work of a slice refers to its published issue, so merging the slice closes it.
import type { RunState } from '../state/run-state.js'

const itemOf = (initiative: RunState | undefined, name: string | undefined) =>
  initiative?.publication?.issues.find(({ slice }) => slice === name)

/** The issue that a slice starts from, when its plan is published in this project. */
export const publishedIssue = (initiative: RunState | undefined, name: string | undefined) =>
  itemOf(initiative, name)?.number ?? null

/** The line that a pull request has for that issue, or undefined when it has none. */
export function publishedReference(run: RunState, runs: readonly RunState[]): string | undefined {
  const initiative = runs.find(({ id }) => id === run.partOf?.run)
  const item = itemOf(initiative, run.sliceSlug ?? run.slug)
  // The person can link another issue, and then that one says what the work closes.
  if (!item?.url || (run.issue !== null && run.issue !== item.number)) return undefined
  return item.number ? `Closes #${item.number}` : `Refs ${item.url}`
}
