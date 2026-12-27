// The checks and the criteria of one attempt, on files that stay the same while they run (#703). What
// changes meanwhile is checked again, because nothing saw it, whoever wrote it: a tool, an editor or a model.

import { rewrittenFiles } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import {
  type CheckFlags,
  formatReport,
  runRepositoryChecks,
  unableChecks,
} from '../check/report.js'
import type { CheckReport } from '../check/run.js'
import { matchesTestPath } from '../check/test-paths.js'
import { git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { during } from '../shared/progress.js'
import type { CriterionResult } from '../state/events.js'
import { type VerifyOptions, verifyCriteria } from './criteria.js'
import { againLine } from './exact.js'
import { treeSnapshot } from './tree.js'

interface Rounds {
  report: CheckReport
  verified: CriterionResult[]
  /** The files that the last round started with. */
  tree: string
  /** The files that it ended with. They differ only in what `rewritten-files` names. */
  after: string
  /** What `rewritten-files` names and the last round wrote again. */
  rewrites: string[]
  /** The round that does not count, with what changed in it. */
  first: { report: CheckReport; files: string[] } | null
  /** What changed in the second round too. Then nothing says that these files passed. */
  moving: string[]
}

/**
 * Run the checks and the criteria, and once more when a file changed meanwhile. What still moves
 * the second time comes back in `moving`, and then the attempt proves nothing.
 */
export async function runRounds(
  work: string,
  spec: string,
  { flags, io, options }: { flags: CheckFlags; io: Io; options: VerifyOptions },
): Promise<Rounds> {
  const allowed = rewrittenFiles(readConfig(work))
  const round = async (last: boolean) => {
    const snapshot = treeSnapshot(work)
    const tree = snapshot.tree()
    const seen = () => {
      const after = snapshot.changed() ?? tree
      const files =
        after === tree
          ? []
          : git(work, ['diff-tree', '-r', '--name-only', '--no-renames', '-z', tree, after])
              .split('\0')
              .filter(Boolean)
      const counts = files.filter((file) => !matchesTestPath(file, allowed))
      return { after, counts, rewrites: files.filter((file) => !counts.includes(file)) }
    }
    const report = await runRepositoryChecks(work, flags, io, options.project)
    const early = seen()
    // Without its checks, or in a round that is going to be repeated, a criterion would say nothing.
    if (unableChecks(report).length || (!last && early.counts.length))
      return { report, tree, verified: [], ...early }
    const verified = await during(io.live, 'criteria', () => verifyCriteria(spec, report, options))
    return { report, tree, verified, ...seen() }
  }
  const one = await round(false)
  const again = one.counts.length > 0 && !unableChecks(one.report).length
  const { counts, ...result } = again ? await round(true) : one
  return {
    ...result,
    first: again ? { report: one.report, files: one.counts } : null,
    moving: again ? counts : [],
  }
}

/** The files that Git ignores while still tracking them: committed once, before they were ignored (#284). */
export function ignoredButTracked(work: string, files: readonly string[]): string[] {
  if (!files.length) return []
  try {
    // --no-index asks about the patterns alone, since git never reports a tracked file as ignored.
    return git(work, ['-c', 'core.quotePath=false', 'check-ignore', '--no-index', '--', ...files])
      .split('\n')
      .filter(Boolean)
  } catch {
    // check-ignore exits 1 when no file is ignored.
    return []
  }
}

/** The first round without its PASS or FAIL, which would look like the result of the attempt. */
export function firstLines(first: Rounds['first'], ignored: readonly string[]): string[] {
  if (!first) return []
  return [
    ...formatReport(first.report).split('\n').slice(0, -1),
    againLine(first.files),
    ...ignored.map(
      (file) =>
        `${file} is in .gitignore but still tracked; removing it from the index stops this.`,
    ),
  ]
}
