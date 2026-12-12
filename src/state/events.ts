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
  /** The client session the command ran in, when an adapter recognised it (#129). */
  session?: ClientSession
}

/** A coding client's session, so what a step cost can be read from its own files (#130). */
export interface ClientSession {
  client: string
  id: string
}

export type RunEvent = Base &
  // A problem framed before any plan: what is wrong, for whom, and how to tell it is solved (#242).

  // A question researched into a brief within a token budget, before any frame or plan (#254).
  (
    | { type: 'discover.started'; slug: string; question: string; budget: number }
    // What the research had spent when the agent asked, read from the client's records; null when
    // they could not be read (#254).
    | { type: 'discover.checked'; spent: number | null; budget: number }
    | { type: 'discover.finished'; spent: number | null; budget: number }
    | {
        type: 'frame.started'
        slug: string
        problem: string
        // The finished brief this frame starts from (#256).
        from?: { run: string; slug: string }
      }
    // The person's decision on a framed problem, with why (#242).
    | { type: 'frame.decided'; decision: FrameDecision; note: string; heard?: Heard }
    | {
        type: 'plan.started'
        slug: string
        // Absent in runs recorded before names carried a type and an issue (#30).
        idea?: string
        workType?: WorkType
        issue?: number | null
        // The released run this plan iterates on or removes, after its learn decision (#97).
        after?: AfterRun
        // The lesson this plan adopts into the repository's guidance (#117).
        lesson?: AdoptedLesson
        // An initiative plans slices rather than one change (#138).
        kind?: 'initiative'
        // The initiative this change is a slice of (#138).
        partOf?: { run: string; slug: string }
        // The framed problem, decided go, or the finished brief this plan starts from (#244, #256).
        from?: { run: string; slug: string }
        // The output tokens the plan may spend, fixed when it starts (#266).
        budget?: number
      }
    // What the plan had spent when the agent asked, read from the client's records (#266).
    // writeAt: the share of the budget from which the check said to write the spec (#277).
    // written: whether the spec or initiative existed at the check, which splits exploring from
    // writing (#283).
    | {
        type: 'plan.checked'
        spent: number | null
        budget: number
        writeAt?: number
        written?: boolean
      }
    | {
        type: 'plan.approved'
        hash: string
        workType?: WorkType
        issue?: number | null
        // An initiative's slices, in order, as approved (#138).
        slices?: Slice[]
        /** A revision confined to Success preserves the in-review build and its proof (#235). */
        successOnly?: true
        /** Whose approval this is: the person's, or the agent's own under approvals none (#257). */
        by?: 'person' | 'agent'
        /** Whether the client's records showed the person's answer before it (#275). */
        heard?: Heard
        /** What the plan spent against its budget when it was approved (#266). */
        spent?: number | null
        budget?: number
        /** The spend split at the last check before the file existed, or null without one (#283). */
        exploring?: number | null
        writing?: number | null
      }
    // Recorded before Git creates either part of a first worktree build (#215).
    | { type: 'build.preparing'; branch: string; worktree: string; base: string; pid?: number }
    | { type: 'build.preparation-cleared' }
    | {
        type: 'build.started'
        branch: string
        base: string
        limit: number
        // The commit that declared the checks on the build branch, when wl made one (#27).
        setupCommit?: string
        // The repository's approvals setting when the build started (#56).
        approvals?: string
        // How far the agent verifies beyond wl, as set when the build started (#74).
        verify?: string
        // The build's own checkout, relative to the repository root, when it has one (#157).
        worktree?: string
        // The command that prepared a new worktree, and how long it took (#158).
        setup?: { command: string; seconds: number }
      }
    | {
        type: 'check.recorded'
        attempt: number
        // The checks passed and no criterion failed.
        passed: boolean
        tree: string
        // The tree after the checks, when a check rewrote files, such as a build writing a
        // tracked output (#284).
        after?: string
        checks: CheckResult[]
        // Each acceptance criterion's result, in the spec's order (#38).
        criteria?: CriterionResult[]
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
    // Why the build had to fix its own check, in the agent's words, so a lesson can say it (#116).
    | { type: 'build.noted'; note: string }
    // The person's word that a build's notes no longer apply, with why (#259).
    | { type: 'notes.retired'; reason: string }
    | { type: 'pr.opened'; url: string; number: number }
    // A draft marked ready for review by wl pr --ready (#54).
    | { type: 'pr.ready'; url: string; number: number }
    // A committed build opened again for a follow-up commit on the same branch (#76).
    // It records the follow-up's own attempt limit, counted afresh (#83).
    | { type: 'build.reopened'; limit?: number; update?: true }
    // The base branch merged into the build by wl build start --update (#247); the merge stays in
    // progress, with any conflicting files, until wl build commit concludes it.
    | { type: 'build.updating'; base: string; conflicts: string[] }
    // A follow-up commit pushed to the build's open pull request (#76).
    | { type: 'pr.updated'; url: string; number: number; commit: string }
    // The build's pull request was closed without being merged, as gh reported it (#149).
    | { type: 'pr.closed'; url: string; number: number }
    // The person stopped the run before its merge; the reason stays in its record (#177).
    | { type: 'run.dropped'; reason: string }
    // The build's pull request was merged, as gh reported it to wl release (#89).
    | {
        type: 'pr.merged'
        url: string
        number: number
        commit: string
        mergedAt: string
        // The pull request head that actually merged, including on a squash (#207).
        head?: string
        // The reviewer's ticked criteria when release read the pull request (#190).
        confirmed?: string[]
      }
    // wl learn checked the Success section before the person decided, so its checks count in the
    // learn step rather than the step before it (#153).
    | { type: 'learn.checked' }
    // A check against a PR head's preview is evidence for review, not a learn decision (#235).
    | { type: 'success.rehearsed'; head: string; preview: string; success: CriterionResult[] }
    // A rehearsal that could not run, so the person sees it whatever the session reports (#257).
    // head: the pull request commit it was refused on; commented: posted on the pull request (#276).
    | { type: 'rehearse.refused'; reason: RehearsalGap; head?: string | null; commented?: boolean }
    // What the person decided after release, with the success checks behind it (#90).
    | {
        type: 'learn.recorded'
        decision: 'keep' | 'iterate' | 'remove'
        note?: string
        success: CriterionResult[]
        heard?: Heard
      }
  )

export type EventType = RunEvent['type']

/**
 * Whether the person's answer was seen before a decision of theirs was recorded (#275): yes, the
 * client's records could not be read, or no client session, where the person runs wl themselves.
 */
export type Heard = 'yes' | 'unknown' | 'no session'

/** Go ahead and plan, keep it on hold, or drop it (#242). */
export type FrameDecision = 'go' | 'hold' | 'drop'

/** Why Success checks were not rehearsed on a preview (#257). */
export type RehearsalGap = 'protected' | 'no preview' | 'no origin'

/** A released run that a later plan continues, and the decision that sent it back (#97). */
export interface AfterRun {
  run: string
  slug: string
  decision: 'iterate' | 'remove'
}

/** One slice of an initiative: a change of its own, planned and built in order (#138). */
export interface Slice {
  slug: string
  type: WorkType
  /** What the slice delivers, in one line. */
  delivers: string
  /**
   * The slices it needs merged before it starts (#159): absent means the one before it, as
   * slices were first built; empty means none, so it can run in parallel with them.
   */
  after?: string[]
  /** The slice that delivers the success measure of the problem the initiative came from (#258). */
  measures?: true
}

/** A lesson a plan adopts, as wl lessons reported it when the plan started (#117). */
export interface AdoptedLesson {
  /** The lesson's id: its pattern, and for a check failing first, the check's name too. */
  id: string
  finding: string
  runs: string[]
}

/** The fields a caller supplies; the store fills in schema, time, run and repository. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
export type NewEvent = DistributiveOmit<RunEvent, 'schema' | 'at' | 'run' | 'repo'>

/** How an acceptance criterion came out in an attempt (#38). */
export type CriterionStatus = 'passed' | 'failed' | 'not run' | 'unverified' | 'person'

export interface CriterionResult {
  text: string
  status: CriterionStatus
  /** What wl saw: the test and the check it ran in, the command's exit, or why it could not tell. */
  evidence: string
}
