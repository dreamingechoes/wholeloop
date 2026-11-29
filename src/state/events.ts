import type { WorkType } from '../plan/naming.js'

// The events a run records. They are the only source of truth about where a piece of work is;
// everything shown to people or to an app is derived from them by projectRun.
export interface CheckResult {
  name: string
  passed: boolean
}

/** A check run on the base, with its command, so a later build can tell whether it still applies. */
export interface BaselineCheck extends CheckResult {
  command: string
}

interface Base {
  schema: 'wholeloop/event@1'
  at: string
  run: string
  repo: string
}

export type RunEvent = Base &
  (
    | {
        type: 'plan.started'
        slug: string
        // Absent in runs recorded before names carried a type and an issue (#30).
        idea?: string
        workType?: WorkType
        issue?: number | null
      }
    | { type: 'plan.approved'; hash: string; workType?: WorkType; issue?: number | null }
    | {
        type: 'build.started'
        branch: string
        base: string
        limit: number
        // The commit that declared the checks on the build branch, when wl made one (#27).
        setupCommit?: string
      }
    | {
        type: 'check.recorded'
        attempt: number
        passed: boolean
        tree: string
        checks: CheckResult[]
      }
    | {
        type: 'check.baseline'
        // Set when an earlier result for the same tree was reused: when it was actually checked.
        checkedAt?: string
        commit: string
        tree: string
        passed: boolean
        checks: BaselineCheck[]
      }
    | {
        type: 'build.committed'
        commit: string
        // The committed tree identifies the build; a reworded commit keeps it (#31).
        tree?: string
        reworded?: boolean
        // Why the change was made, as given at commit time; the pull request reuses it (#32).
        why?: string
        // The repository's commit hooks that ran and passed before the commit (#51).
        hooks?: string[]
      }
    | { type: 'pr.opened'; url: string; number: number }
    // A draft marked ready for review by wl pr --ready (#54).
    | { type: 'pr.ready'; url: string; number: number }
  )

export type EventType = RunEvent['type']

/** The fields a caller supplies; the store fills in schema, time, run and repository. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
export type NewEvent = DistributiveOmit<RunEvent, 'schema' | 'at' | 'run' | 'repo'>
