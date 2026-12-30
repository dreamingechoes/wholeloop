// What a review from several angles amounts to (#519). wl counts it from the recorded findings, so
// reading the same change again cannot turn a 7 into a 9 by itself.
import type { angleFinding, angleReview, reviewFinding, reviewResult } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import { joinPlace } from './join.js'

export type AngleReview = Value<typeof angleReview>
export type AngleFinding = Value<typeof angleFinding>
type ReviewResult = Value<typeof reviewResult>

/**
 * How much a finding matters, from more to less. A minor one takes no points, so it never holds a
 * change back.
 */
export const LEVELS = ['serious', 'important', 'minor'] as const
const TAKES = { serious: 5, important: 2, minor: 0 } as const

/** Findings that a second reviewer has to look at. A minor one never counts, so it needs none. */
export const challenged = (findings: readonly AngleFinding[]) =>
  findings.filter(({ level, apart }) => level !== 'minor' && !apart)

/** What is left after the second look. Only a refutation takes a finding away. */
export const standing = (findings: readonly AngleFinding[]) =>
  challenged(findings).filter(({ verdict }) => verdict !== 'refuted')

/** The problems that the second reviewer has not judged yet. */
export const unanswered = ({ findings }: Pick<AngleReview, 'findings'>) =>
  challenged(findings).filter(({ verdict }) => !verdict)

/** An angle answered once its reader finished and each finding that counts got its second look. */
export const answered = (angle: Pick<AngleReview, 'read' | 'findings'>) =>
  Boolean(angle.read) && !unanswered(angle).length

/** The angles that were asked and did not answer. One that still waits for the others was not. */
export const silentOf = (angles: readonly AngleReview[]) =>
  angles.filter((angle) => !answered(angle) && !(angle.waits && !angle.turns.length))

/**
 * The number of one question, or null while it has no whole answer. Only what stands takes points
 * away.
 */
export const scoreOf = (angle: Pick<AngleReview, 'read' | 'findings'>): number | null =>
  answered(angle)
    ? Math.max(
        0,
        standing(angle.findings).reduce((left, { level }) => left - TAKES[level], 10),
      )
    : null

/**
 * The result of every question, with the findings in order of weight and a count of what was left
 * out. With `merge`, what several angles say of one place is one finding that names them all.
 */
export function resultOf(angles: readonly AngleReview[], merge = false): ReviewResult {
  const all = angles.flatMap(({ findings }) => findings)
  const late = all.filter((finding) => finding.late).length
  const kept = angles
    .flatMap(({ angle, findings }) => standing(findings).map((finding) => ({ ...finding, angle })))
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level))
  const unique: typeof kept = []
  for (const finding of kept) {
    const same = joinPlace(unique, finding, (item) =>
      JSON.stringify([item.file, item.line, ...(merge ? [] : [item.angle, item.note])]),
    )
    if (same === finding) continue
    // One place can have two problems, so the words of the second angle stay next to the first.
    if (!same.note.includes(finding.note))
      same.note = `${same.note} ${finding.angle}: ${finding.note}`
    same.angle = [...new Set([...same.angle.split(', '), finding.angle])].join(', ')
    if (finding.asks) same.asks = finding.asks
  }
  return {
    state: angles.every(answered) ? 'complete' : 'incomplete',
    scores: angles.map((angle) => ({ angle: angle.angle, score: scoreOf(angle) })),
    findings: unique.map((finding, index) => ({ ...finding, number: index + 1 })),
    leftOut: {
      minor: all.filter(({ level, apart }) => level === 'minor' && !apart).length,
      refuted: all.filter(({ verdict }) => verdict === 'refuted').length,
      apart: all.filter(({ apart, late }) => apart && !late).length,
      ...(late ? { late } : {}),
    },
  }
}

/** The findings that count, as a build or a pull request reads them. */
export const countedFindings = (angles: readonly AngleReview[]): Value<typeof reviewFinding>[] =>
  resultOf(angles).findings.map(({ file, line, note, angle, level }) => ({
    file,
    line,
    note,
    angle,
    level,
  }))
