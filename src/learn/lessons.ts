// Recurring patterns in the work itself, read from the runs the store already holds (#91). A
// lesson is a suggestion with its evidence; nothing here changes or records anything, because a
// lesson is kept only if the person finds it helps (#88).
import { readableEvidence } from '../release/review.js'
import { failureSummary } from '../shared/evidence.js'
import type { RunState } from '../state/project.js'

export type Pattern =
  | 'first-attempt'
  | 'first-attempt-criteria'
  | 'own-check'
  | 'unverified-tests'
  | 'out-of-attempts'
  | 'failing-base'
  | 'sent-back'

export interface Lesson {
  /** What --lesson names: the pattern, plus the check's name for a check failing first (#117). */
  id: string
  pattern: Pattern
  finding: string
  /** The builds that show it, by slug. */
  runs: string[]
  /** Evidence worth reading in full, such as the person's own words after release. */
  details?: string[]
  suggestion: string
  file?: string
}

/**
 * What findLessons looks for, in its order, so an empty result can say what was checked (#96):
 * "nothing recurs" means little unless the person knows what was looked for.
 */
export const LOOKED_FOR: Record<Pattern, string> = {
  'first-attempt': 'checks failing first',
  'first-attempt-criteria': 'criteria failing first',
  'own-check': 'builds fixing their own check',
  'unverified-tests': 'criteria wl could not verify',
  'out-of-attempts': 'builds out of attempts or followed up',
  'failing-base': 'a failing base',
  'sent-back': 'changes sent back after release',
}

/**
 * A build's notes as lessons repeat them. Retired notes still count the build that fixed its own
 * check, which happened; only their text stops being offered as guidance (#259).
 */
export const liveNotes = (run: RunState) => (run.notesRetired === undefined ? run.notes : [])

/** A pattern is a lesson only when it recurs in at least this many builds. */
export const RECUR = 2

/**
 * The lessons the runs show. recur is how many builds make a pattern a lesson; following an adopted
 * lesson (#118) asks for 1, to name every build that repeated it.
 */
export function findLessons(runs: readonly RunState[], recur = RECUR): Lesson[] {
  const builds = runs.filter((run) => run.branch !== null)
  const total = builds.length
  const share = (shown: RunState[]) => `${shown.length} of ${total} builds`
  const slugs = (shown: RunState[]) => shown.map((run) => run.slug)
  const lessons: Lesson[] = []

  // A check that fails on the build's own first attempt, follow-ups apart, spends attempts the
  // agent could have saved by running it while implementing.
  const firstFailures = new Map<string, RunState[]>()
  for (const run of builds) {
    const first = run.history.find((entry) => entry.followUp === 0 && entry.attempt === 1)
    for (const name of first?.passed === false ? first.failing : [])
      if (!name.startsWith('criterion '))
        firstFailures.set(name, [...(firstFailures.get(name) ?? []), run])
  }
  for (const [name, shown] of [...firstFailures].sort(([a], [b]) => a.localeCompare(b)))
    if (shown.length >= recur)
      lessons.push({
        id: `first-attempt:${name}`,
        pattern: 'first-attempt',
        finding: `The check ${name} failed on the first attempt in ${share(shown)}.`,
        runs: slugs(shown),
        suggestion: `Run ${name} while implementing, before wl check --for, so no attempt is spent on it. If it is slow, a quicker check for the same rule would help.`,
      })

  // A first attempt that passed the checks but failed a criterion. With a failing check the
  // criteria often fail as a consequence, so those attempts are left to the pattern above. The
  // failing command is not named: each spec keeps its scripts in its own folder, so commands
  // from different builds never match even when they fail for the same reason.
  const firstAttempt = (run: RunState) =>
    run.history.find((entry) => entry.followUp === 0 && entry.attempt === 1)
  const criteriaFirst = builds.filter((run) => {
    const first = firstAttempt(run)
    return (
      first?.passed === false &&
      first.failing.length > 0 &&
      first.failing.every((name) => name.startsWith('criterion '))
    )
  })
  if (criteriaFirst.length >= recur)
    lessons.push({
      id: 'first-attempt-criteria',
      pattern: 'first-attempt-criteria',
      finding: `A criterion failed on the first attempt while the checks passed, in ${share(criteriaFirst)}.`,
      runs: slugs(criteriaFirst),
      // The generic finding does not stop a repeat; what actually failed in each build does (#107).
      // A build's own note says why; the evidence line only says what (#116).
      details: criteriaFirst.flatMap((run) => {
        const failed = liveNotes(run)[0] ?? whatFailed(firstAttempt(run)?.failedEvidence ?? [])
        return failed ? [`${run.slug}: ${failed}`] : []
      }),
      suggestion:
        'Run each criterion command while implementing, before wl check --for, so a mistake in the change or in the command itself costs no attempt.',
    })

  // A build that fixed its own check may have passed every attempt, so this reads the notes the
  // agent recorded rather than the attempts (#116).
  const ownCheck = builds.filter((run) => run.notes.length > 0)
  if (ownCheck.length >= recur)
    lessons.push({
      id: 'own-check',
      pattern: 'own-check',
      finding: `A build had to fix its own check, in ${share(ownCheck)}.`,
      runs: slugs(ownCheck),
      details: ownCheck.flatMap((run) => liveNotes(run).map((text) => `${run.slug}: ${text}`)),
      suggestion:
        'Add what these notes say about the repository to its guidance, so the next spec and build start from it.',
    })

  const unverified = builds.filter((run) =>
    (run.lastCheck?.criteria ?? []).some(
      (criterion) => criterion.status === 'unverified' && criterion.evidence.includes('by name'),
    ),
  )
  if (unverified.length >= recur)
    lessons.push({
      id: 'unverified-tests',
      pattern: 'unverified-tests',
      finding: `Test criteria could not be verified in ${share(unverified)}, because the checks do not print test names.`,
      runs: slugs(unverified),
      suggestion:
        'Declare a check whose runner prints each test, such as one with a verbose reporter: wl config add-check test "<command>" --replace.',
    })

  // Dropping is a decision to stop. The attempts and notes before it remain evidence (#177).
  const strained = builds.filter(
    // A follow-up that only brought the base in is not a sign of a spec that left something out.
    (run) => run.phase !== 'dropped' && (run.phase === 'blocked' || run.followUp - run.updates > 0),
  )
  if (strained.length >= recur)
    lessons.push({
      id: 'out-of-attempts',
      pattern: 'out-of-attempts',
      finding: `${share(strained)} ran out of attempts or needed a follow-up.`,
      runs: slugs(strained),
      suggestion:
        'Look at what their specs left unsaid: edge cases, or criteria a review or the person had to add later. The spec guide may need a line for it.',
    })

  const failingBase = builds.filter((run) => run.baseline?.passed === false)
  if (failingBase.length >= recur) {
    const checks = [
      ...new Set(
        failingBase.flatMap((run) =>
          (run.baseline?.checks ?? []).filter((check) => !check.passed).map((check) => check.name),
        ),
      ),
    ].sort()
    lessons.push({
      id: 'failing-base',
      pattern: 'failing-base',
      finding: `The base already failed ${checks.join(', ')} before ${share(failingBase)}.`,
      runs: slugs(failingBase),
      suggestion: 'Fix the base first, in a change of its own, so builds start from green.',
    })
  }
  // The person's decision after release is the most direct evidence there is: a change sent back
  // shows what neither the spec nor the checks caught before the merge.
  const sentBack = runs.filter(
    (run) => run.learned?.decision === 'iterate' || run.learned?.decision === 'remove',
  )
  const decided = runs.filter((run) => run.learned !== null).length
  if (sentBack.length >= recur)
    lessons.push({
      id: 'sent-back',
      pattern: 'sent-back',
      finding: `${sentBack.length} of ${decided} changes were sent back after release.`,
      runs: slugs(sentBack),
      details: sentBack.map(
        (run) =>
          `${run.slug}, ${run.learned?.decision}: ${run.learned?.note ?? 'no reason recorded'}`,
      ),
      suggestion:
        'Read what the person noticed after release. A criterion checked by the person, or a line in the spec guide, could catch it before the merge.',
    })
  return lessons
}

/**
 * The first thing a build's failed criteria reported, without the command that a teammate cannot
 * run: what the command printed when there is something, otherwise the evidence itself.
 */
function whatFailed(evidence: string[]): string | null {
  const first = evidence.find((item) => !/: same result as criterion \d+$/.test(item))
  if (!first) return null
  // Logs before #302 have one space after the colon. Later failures keep the command's output tail.
  const printed = /^command [^\n]* (?:exited (?:-?\d+|null)|timed out[^:\n]*):\s(.+)$/s.exec(
    first,
  )?.[1]
  return (printed ? failureSummary(printed)?.slice(0, 160) : null) ?? readableEvidence(first)
}

/** The lessons as lines: each finding, its details and its suggestion. */
export function lessonLines(lessons: readonly Lesson[]): string[] {
  return lessons.flatMap((lesson) => [
    `- ${lesson.finding} (${lesson.runs.join(', ')}) [${lesson.id}]`,
    ...(lesson.details ?? []).map((detail) => `  ${detail}`),
    `  Suggestion: ${lesson.suggestion}`,
    ...(lesson.file ? [`  Owning file: ${lesson.file}.`] : []),
  ])
}

/**
 * A headless step may run only wl commands, so a suggestion to run criterion commands by hand
 * would make its client refuse the call and stop the run. There, wl check --for runs them.
 */
export function headlessLessons(lessons: readonly Lesson[]): Lesson[] {
  return lessons.map((lesson) =>
    lesson.id === 'first-attempt-criteria'
      ? {
          ...lesson,
          suggestion:
            'Only wl commands run in this step. Before wl check --for, which runs each criterion command, trace each command against the change, since a failed check costs an attempt.',
        }
      : lesson,
  )
}

/**
 * The lessons a plan or a build starts with (#107): this repository's only, since what one
 * project teaches rarely applies to another. Nothing when there are none.
 */
export function startLines(lessons: readonly Lesson[]): string[] {
  return lessons.length ? ['Lessons from earlier builds here:', ...lessonLines(lessons)] : []
}

/** How many builds and decisions after release the lessons were read from. */
export function lessonCounts(runs: readonly RunState[]): { builds: number; decisions: number } {
  return {
    builds: runs.filter((run) => run.branch !== null).length,
    decisions: runs.filter((run) => run.learned !== null).length,
  }
}

/** The report: current lessons, or what was looked for, then the adopted ones (#118). */
export function formatLessons(
  lessons: readonly Lesson[],
  counts: { builds: number; decisions: number },
  scope: string,
  adopted: readonly string[] = [],
): string {
  const { builds, decisions } = counts
  if (!lessons.length)
    return [
      `No pattern recurs in at least ${RECUR} of the ${builds} builds ${scope} yet.`,
      `Looked for, in ${builds} builds and ${decisions} ${decisions === 1 ? 'decision' : 'decisions'} after release: ${Object.values(LOOKED_FOR).join(', ')}.`,
      ...adopted,
    ].join('\n')
  return [
    `Lessons from ${builds} builds ${scope}:`,
    ...lessonLines(lessons),
    ...adopted,
    'Nothing was changed: act on a lesson only if it helps.',
  ].join('\n')
}
