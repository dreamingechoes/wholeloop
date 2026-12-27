// How a review from several angles reads in a terminal, in a file and in a pull request.
import { type Choice, choiceName } from '../run/choice.js'
import { count } from '../shared/count.js'
import type { ReviewSession } from '../state/reviews.js'
import { type AngleFinding, type AngleReview, answered, resultOf } from './score.js'

/** The name of what was reviewed, as a person types it. */
export const nameOf = ({ target }: Pick<ReviewSession, 'target'>) =>
  target.replace(/^(?:run|branch):/, '')

/** The width of a column. */
export const widest = (names: readonly string[]) => Math.max(0, ...names.map((name) => name.length))
/** The angles that read only once the others are content, which says why fewer of them start. */
export const waitingLine = (angles: readonly AngleReview[]): string[] => {
  const waiting = angles
    .filter((angle) => angle.waits && !answered(angle))
    .map(({ angle }) => angle)
  return waiting.length
    ? [
        `  ${waiting.join(', ')}  read${waiting.length === 1 ? 's' : ''} once the others are content`,
      ]
    : []
}
const place = ({ file, line }: Pick<AngleFinding, 'file' | 'line'>) => `${file}:${line}`

/** Which model answers each question, before anything is spent. */
export const choiceLines = (
  angles: readonly { angle: string; choice: Choice }[],
  refuter: Choice,
) => {
  const width = widest(['second look', ...angles.map(({ angle }) => angle)])
  return [...angles, { angle: 'second look', choice: refuter }].map(
    ({ angle, choice }) => `  ${angle.padEnd(width)}  ${choiceName(choice)}`,
  )
}

/** Why an angle has no score, in the words of its last turn. */
const problemOf = ({ turns }: AngleReview) => turns.filter(({ problem }) => problem).at(-1)?.problem

/** One line for each angle: aligned for a terminal, or a list for Markdown. */
function scoreLines(angles: readonly AngleReview[], markdown = false): string[] {
  const result = resultOf(angles)
  const width = widest(angles.map(({ angle }) => angle))
  return angles.map((angle, index) => {
    const score = result.scores[index]?.score ?? null
    const own = result.findings.filter((finding) => finding.angle === angle.angle)
    const levels = (['serious', 'important'] as const).flatMap((level) => {
      const found = own.filter((finding) => finding.level === level).length
      return found ? [`${found} ${level}`] : []
    })
    const problem = score === null ? problemOf(angle) : undefined
    const silent =
      angle.waits && !angle.turns.length ? 'waits' : `no answer${problem ? `. ${problem}` : ''}`
    const said = [angle.angle, score === null ? silent : String(score)].join(': ')
    if (markdown) return `- ${[said, ...levels].join(', ')}`
    return `  ${angle.angle.padEnd(width)}  ${score === null ? silent : `${String(score).padStart(2)}${levels.length ? `   ${levels.join(', ')}` : ''}`}`
  })
}

/** What counts, then what does not, each with its own reason. */
/**
 * What counted. Without a target it is Markdown for the pull request, where nobody else has the
 * record that the last line would send them to.
 */
export function angleReport(record: ReviewSession, target?: string): string[] {
  const angles = record.angles ?? []
  const { findings, leftOut, state } = resultOf(angles)
  const out = [
    ...(leftOut.minor ? [`${leftOut.minor} minor`] : []),
    ...(leftOut.refuted ? [`${leftOut.refuted} refuted`] : []),
    ...(leftOut.apart ? [`${leftOut.apart} outside the change`] : []),
    ...(leftOut.late ? [`${leftOut.late} found late`] : []),
  ]
  return [
    ...scoreLines(angles, !target),
    ...(record.skipped ?? []).map(({ angle, reason }) =>
      target ? `  ${angle}  not needed: ${reason}` : `- ${angle}: not needed, ${reason}`,
    ),
    ...(record.editsAngles?.length
      ? [
          `The change edits how it is reviewed (${record.editsAngles.join(', ')}). It was reviewed with what its base has.`,
        ]
      : []),
    ...(target ? [] : ['']),
    ...findings.flatMap(({ number, level, angle, note, verdict, because, ...at }) => [
      `${number}. ${level}, ${angle}: ${place(at)}`,
      `   ${note}`,
      ...(because ? [`   The change causes it: ${because}`] : []),
      ...(verdict === 'unsure' ? ['   The second reviewer could not tell.'] : []),
    ]),
    ...(state === 'complete' && !findings.length
      ? [
          angles.length
            ? 'Nothing serious or important was found.'
            : 'No angle was needed for this change.',
        ]
      : []),
    ...(out.length
      ? [`Not counted: ${out.join(', ')}.${target ? ` wl review show ${target} lists them.` : ''}`]
      : []),
  ]
}

/** Everything that was found, by angle, with the second look at each finding. */
export function allFindings(record: ReviewSession): string[] {
  return (record.angles ?? []).flatMap(({ angle, findings }) => [
    `${angle}: ${findings.length ? '' : 'no findings'}`.trimEnd(),
    ...findings.flatMap(({ number, level, note, because, apart, late, verdict, reason, ...at }) => [
      `  ${number}. ${level}: ${place(at)}`,
      `     ${note}`,
      ...(because ? [`     The change causes it: ${because}`] : []),
      ...(late
        ? [
            '     Not counted: this angle had already read that part, and the correction left it alone.',
          ]
        : apart
          ? ['     Not counted: its line is not in the change, and nobody said why.']
          : []),
      ...(verdict ? [`     ${verdict}${reason ? `: ${reason}` : ''}`] : []),
    ]),
  ])
}

/** How many turns a review took and what they cost. */
export function spentLine(record: ReviewSession): string {
  const turns = (record.angles ?? []).flatMap((angle) => angle.turns)
  const known = turns.every(({ tokens }) => tokens !== null)
  const tokens = turns.reduce((sum, turn) => sum + (turn.tokens ?? 0), 0)
  return `${turns.length} ${turns.length === 1 ? 'turn' : 'turns'}, ${known ? count(tokens) : 'unknown'} output tokens`
}
