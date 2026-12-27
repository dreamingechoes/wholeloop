// How the reviews of a plan read in a terminal, in wl plan check and in the report of a run (#527).

import { widest } from '../review/angle-lines.js'
import { lastSeries } from '../review/gate.js'
import { asideLines } from '../review/gate-lines.js'
import type { PlanReviews, PlanRound } from './review-gate.js'

const shown = (score: number | null) => (score === null ? '–' : String(score))
const levels = (round: PlanRound, name: string) =>
  (['serious', 'important'] as const)
    .flatMap((level) => {
      const own = round.findings.filter((item) => item.angle === name && item.level === level)
      return own.length ? [`${own.length} ${level}`] : []
    })
    .join(', ')

/**
 * The findings of a round with their place and, when only the person can decide it, the question
 * for them.
 */
export const findingsOf = (round: Pick<PlanRound, 'findings'>) =>
  round.findings.flatMap(({ level, angle, file, line, note, asks }, index) => [
    `${index + 1}. ${level}, ${angle}: ${file}:${line}`,
    `   ${note}`,
    ...(asks ? [`   For the person: ${asks}`] : []),
  ])

/** The scores of every round of this series, and what the last one left open. */
export function reviewedLines({ gate, reviews }: PlanReviews): string[] {
  const last = reviews.at(-1)
  if (!last) return []
  // Without a minimum each review stands by itself, although it also read the one before.
  const series = gate ? lastSeries(reviews) : [last]
  const width = widest(last.scores.map(({ angle }) => angle))
  // Whoever corrects the text can take the small ones along, so only then are they written out.
  const correcting = Boolean(gate && !last.passed)
  const aside = last.aside.filter(
    ({ why, late }) => !late && !(correcting && why === 'minor'),
  ).length
  return [
    ...last.scores.map(({ angle, minimum, waits }) => {
      const scores = series.map(({ scores }) =>
        shown(scores.find((score) => score.angle === angle)?.score ?? null).padStart(2),
      )
      const note = [
        levels(last, angle),
        ...(gate && minimum !== undefined && minimum !== gate.minimum ? [`needs ${minimum}`] : []),
        ...(waits ? ['waited'] : []),
      ]
        .filter(Boolean)
        .join('; ')
      return `  ${angle.padEnd(width)}  ${scores.join('  ')}${note && `   ${note}`}`
    }),
    ...(last.skipped ?? []).map(({ angle, reason }) => `  ${angle}  not needed: ${reason}`),
    ...findingsOf(last),
    ...(last.findings.length
      ? []
      : [
          last.scores.length
            ? 'Nothing serious or important was found.'
            : 'No angle was needed for this plan.',
        ]),
    ...asideLines(last.aside, correcting ? undefined : 'late'),
    ...(aside
      ? [
          `Not counted: ${aside} that ${aside === 1 ? 'is' : 'are'} minor or refuted. wl review show ${last.review} lists ${aside === 1 ? 'it' : 'them'}.`,
        ]
      : []),
    ...(gate
      ? [
          last.passed
            ? `Every angle reached the minimum of ${gate.minimum}.`
            : `Not every angle reached the minimum of ${gate.minimum}.`,
        ]
      : []),
  ]
}

/** One line for who is about to approve this text. */
export function scoreLine(reviews: PlanReviews | undefined, hash: string): string[] {
  const last = reviews?.reviews.at(-1)
  if (!last) return []
  const scores = last.scores.map(({ angle, score }) => `${angle} ${shown(score)}`).join(', ')
  const skipped = (last.skipped ?? []).map(({ angle }) => angle).join(', ')
  return [
    `Review: ${[scores, ...(skipped ? [`not needed: ${skipped}`] : [])].filter(Boolean).join('; ')}${reviews?.gate ? ` (minimum ${reviews.gate.minimum})` : ''}${last.hash === hash ? '' : ', of an earlier text'}.`,
  ]
}
