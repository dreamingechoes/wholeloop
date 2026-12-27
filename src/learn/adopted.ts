// Whether a lesson adopted into the repository's guidance helped (#118). The brief keeps a lesson
// only if the following runs show it helped, so each adoption is followed by the builds after its
// merge. Pure: it reads the runs it is given and changes nothing.
import { defaultSkillInvoker, type SkillInvoker } from '../agent/skill.js'
import type { RunState } from '../state/run-state.js'
import { findLessons, type Lesson, RECUR } from './lessons.js'

/** Builds since the merge needed before a verdict means anything. */
const ENOUGH = 3

export type Verdict = 'early' | 'holding' | 'not-helping'

export interface Adopted {
  /** The lesson's id, as --lesson took it. */
  pattern: string
  finding: string
  file?: string
  /** The run that adopted it, by slug, and its merge. */
  run: string
  merged: string
  mergedAt: string
  /** Builds in the same repository that started after the merge. */
  since: number
  /** Those of them that showed the pattern again, by slug. */
  repeated: string[]
  verdict: Verdict
}

/**
 * The lessons to report now, and how each adopted one is doing. An adopted lesson is reported
 * again only once it recurs after its merge, and then from those builds alone: the builds before
 * it are what the guidance line answered.
 */
export function followLessons(runs: readonly RunState[]): {
  current: Lesson[]
  adopted: Adopted[]
} {
  const adopted: Adopted[] = []
  const recurring = new Map<string, Lesson>()
  // The latest merge of each lesson is the guidance line in force.
  const adoptions = new Map<string, RunState>()
  for (const run of runs)
    if (run.lesson && run.merge) {
      const known = adoptions.get(run.lesson.id)
      if (!known?.merge || Date.parse(known.merge.at) < Date.parse(run.merge.at))
        adoptions.set(run.lesson.id, run)
    }
  for (const [id, run] of adoptions) {
    if (!run.lesson || !run.merge) continue
    const mergedAt = Date.parse(run.merge.at)
    const since = runs.filter(
      (other) =>
        other.repo === run.repo &&
        other.id !== run.id &&
        other.branch !== null &&
        other.buildStartedAt !== null &&
        Date.parse(other.buildStartedAt) > mergedAt,
    )
    const repeated = findLessons(since, 1).find((lesson) => lesson.id === id)?.runs ?? []
    const verdict: Verdict =
      repeated.length >= RECUR ? 'not-helping' : since.length < ENOUGH ? 'early' : 'holding'
    if (verdict === 'not-helping') {
      const again = findLessons(since).find((lesson) => lesson.id === id)
      if (again) recurring.set(id, again)
    }
    adopted.push({
      pattern: id,
      finding: run.lesson.finding,
      ...(run.lesson.file ? { file: run.lesson.file } : {}),
      run: run.slug,
      merged: run.merge.commit,
      mergedAt: run.merge.at,
      since: since.length,
      repeated,
      verdict,
    })
  }
  const current = findLessons(runs).flatMap((lesson) => {
    if (!adoptions.has(lesson.id)) return [lesson]
    const again = recurring.get(lesson.id)
    return again ? [again] : []
  })
  return { current, adopted }
}

/** Each adopted lesson as lines: where it was merged, the builds since, and what they show. */
export function adoptedLines(
  adopted: readonly Adopted[],
  invoke: SkillInvoker = defaultSkillInvoker,
): string[] {
  if (!adopted.length) return []
  return [
    'Adopted:',
    ...adopted.flatMap((item) => [
      `- ${item.finding} Adopted in ${item.run}, merged ${item.merged.slice(0, 7)} on ${item.mergedAt.slice(0, 10)}.${item.file ? ` Owning file: ${item.file}.` : ''}`,
      `  Since then: ${item.since === 1 ? '1 build' : `${item.since} builds`}, repeated in ${item.repeated.length ? `${item.repeated.length} (${item.repeated.join(', ')})` : 'none'}.`,
      `  ${verdictLine(item, invoke)}`,
    ]),
  ]
}

function verdictLine(item: Adopted, invoke: SkillInvoker): string {
  if (item.verdict === 'not-helping')
    return `It has not helped yet: revise ${item.file ?? 'the guidance'}, or remove it with ${invoke('wl-learn', `${item.run} --decision remove`).command} and a new plan after it.`
  if (item.verdict === 'early')
    return `Too early to tell: it needs ${ENOUGH} builds since the merge.`
  return 'It is holding: no more than one build since repeated it.'
}
