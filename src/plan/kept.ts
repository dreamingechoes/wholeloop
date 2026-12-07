// The checks earlier work kept next to its spec, offered to a new plan (#141). A script in a work
// folder is never committed, so once its run is released nothing points to it, and a later change
// to the same files checks less than the earlier build already could.
import type { RunState } from '../state/project.js'

/** What wl itself writes in a work folder: everything else there was kept by the build. */
export const WL_FILES = new Set(['spec.md', 'issue.md', 'initiative.md', 'change.diff'])

/** At most this many earlier runs are listed, so the plan start stays short. */
export const MAX_KEPT = 5
const MAX_FILES = 4

export interface KeptCheck {
  slug: string
  /** The spec's title: what the earlier run delivered. */
  title: string
  /** The files its merge changed, or null when the merge is not available here. */
  changed: string[] | null
  kept: string[]
}

/** The released runs whose folder still holds a kept file, most recently merged first. */
export function keptCandidates(
  runs: readonly RunState[],
  files: (slug: string) => string[],
): { run: RunState; kept: string[] }[] {
  return runs
    .filter((run) => run.merge && run.kind === 'change')
    .sort((a, b) => (b.merge?.at ?? '').localeCompare(a.merge?.at ?? ''))
    .flatMap((run) => {
      const kept = files(run.slug)
        .filter((name) => !WL_FILES.has(name) && !name.startsWith('.'))
        .sort()
      return kept.length ? [{ run, kept }] : []
    })
    .slice(0, MAX_KEPT)
}

export function keptLines(kept: readonly KeptCheck[]): string[] {
  if (!kept.length) return []
  return [
    'Checks kept by earlier work here:',
    ...kept.map((item) => {
      const title = item.title.replace(/[.!?]*$/, '')
      const shown = item.changed?.slice(0, MAX_FILES) ?? []
      const more = (item.changed?.length ?? 0) - shown.length
      const changed = shown.length
        ? ` Changed ${shown.join(', ')}${more ? ` and ${more} more` : ''}.`
        : ''
      return `- ${item.slug}: ${title}.${changed} Kept: ${item.kept.join(', ')}`
    }),
  ]
}
