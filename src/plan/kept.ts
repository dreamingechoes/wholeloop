// The checks earlier work kept next to its spec, offered to a new plan (#141). A script in a work
// folder is never committed, so once its run is released nothing points to it, and a later change
// to the same files checks less than the earlier build already could.
import type { RunState } from '../state/run-state.js'
import { WORK_DIR } from '../workspace/paths.js'
import { criterionLines } from './criteria.js'
import { parseSpec, SUCCESS } from './spec.js'

/** What wl itself writes in a work folder: everything else there was kept by the build. */
export const WL_FILES = new Set([
  'spec.md',
  'issue.md',
  'template.md',
  'initiative.md',
  'outcome.md',
  'change.diff',
  'summary.md',
  'guide.md',
])

/** At most this many earlier runs are listed, so the plan start stays short. */
const MAX_KEPT = 5
const MAX_FILES = 4

export interface KeptCheck {
  slug: string
  /** The spec's title: what the earlier run delivered. */
  title: string
  /** The files its merge changed, or null when the merge is not available here. */
  changed: string[] | null
  kept: string[]
}

interface Evidence {
  changed(run: RunState): string[] | null
  specification(run: RunState): string
}

interface Replacement {
  slug: string
  script: string
  by: string
}

function namesScript(lines: readonly string[], path: string): boolean {
  return lines.some((line) => {
    const parts = line.split(path)
    return parts.slice(1).some((after, index) => {
      const before = (parts[index] ?? '').replace(/\.\/$/, '')
      return (!before || /[\s"'\x60(=]$/.test(before)) && (!after || /^[\s"'\x60);,|&]/.test(after))
    })
  })
}

/** Later changes to the same files carry forward only the scripts their criteria still name. */
export function keptCandidates(
  runs: readonly RunState[],
  files: (slug: string) => string[],
  evidence: Evidence,
) {
  const merged = runs
    .filter((run) => run.merge && run.kind === 'change')
    .sort((a, b) => (b.merge?.at ?? '').localeCompare(a.merge?.at ?? ''))
  const checks = new Map<RunState, { criteria: string[]; success: string[] }>()
  const checksOf = (run: RunState) => {
    const known = checks.get(run)
    if (known) return known
    const { sections } = parseSpec(evidence.specification(run))
    const lines = {
      criteria: criterionLines(sections.get('Acceptance criteria') ?? ''),
      success: criterionLines(sections.get(SUCCESS) ?? ''),
    }
    checks.set(run, lines)
    return lines
  }
  const replaced: Replacement[] = []
  const candidates = merged.flatMap((run, index) => {
    const scripts = files(run.slug)
      .filter((name) => !WL_FILES.has(name) && !name.startsWith('.'))
      .sort()
    if (!scripts.length) return []
    const paths = evidence.changed(run) ?? []
    const later = merged
      .slice(0, index)
      .reverse()
      .filter(
        (other) =>
          (other.merge?.at ?? '') > (run.merge?.at ?? '') &&
          paths.length &&
          evidence.changed(other)?.some((path) => paths.includes(path)),
      )
    const kept = scripts.filter((script) => {
      const path = `${WORK_DIR}/${run.slug}/${script}`
      const { criteria, success } = checksOf(run)
      // A deployed site's check belongs to learn, unless it also proved the build (#204).
      if (namesScript(success, path) && !namesScript(criteria, path)) return false
      const newer = later.find((other) => !namesScript(checksOf(other).criteria, path))
      if (newer && replaced.length < 3) replaced.push({ slug: run.slug, script, by: newer.slug })
      return !newer
    })
    return kept.length ? [{ run, kept }] : []
  })
  return { candidates: candidates.slice(0, MAX_KEPT), replaced }
}

/** The checks that a plan can use again, and the ones that a later work replaced. */
export function keptLines(
  kept: readonly KeptCheck[],
  replaced: readonly Replacement[] = [],
): string[] {
  return [
    ...(kept.length ? ['Checks kept by earlier work here:'] : []),
    ...kept.map((item) => {
      const title = item.title.replace(/[.!?]*$/, '')
      const shown = item.changed?.slice(0, MAX_FILES) ?? []
      const more = (item.changed?.length ?? 0) - shown.length
      const changed = shown.length
        ? ` Changed ${shown.join(', ')}${more ? ` and ${more} more` : ''}.`
        : ''
      return `- ${item.slug}: ${title}.${changed} Kept: ${item.kept.join(', ')}`
    }),
    ...replaced.map(
      ({ slug, script, by }) => `Not offered: ${script} kept by ${slug}, replaced by ${by}.`,
    ),
  ]
}
