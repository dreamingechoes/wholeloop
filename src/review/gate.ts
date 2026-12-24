// What a review has to reach before its build is committed (#523). wl decides it from recorded rounds,
// because an instruction to go on correcting is forgotten in a long conversation.
import type { gateRound, gateState, reviewGate } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import { count } from '../shared/count.js'
import { touches } from './angle-files.js'
import type { Angle } from './angles.js'
import { type AngleFinding, type AngleReview, resultOf, scoreOf, standing } from './score.js'

export type Gate = Value<typeof reviewGate>
export type Round = Value<typeof gateRound>
/** The gate that a build started with, and what happened at it. */
export type ReviewGate = Value<typeof gateState>
export type GateReview = ReviewGate['reviews'][number]

/** One of the two places that can ask for a minimum: the repository, or the person. */
export interface Asks {
  from: Gate['from']
  minimum?: number
  /** Its own minimum for single angles, by name. */
  angles: Readonly<Record<string, number>>
}

/** What a build has to reach. The higher of the two counts, so nobody loosens what the other asked. */
export function gateOf(
  asks: readonly Asks[],
  angles: readonly string[],
  rounds: number,
): Gate | null {
  const asking = asks.filter(({ minimum }) => minimum !== undefined)
  if (!asking.length) return null
  const minimum = Math.max(...asking.map(({ minimum = 0 }) => minimum))
  return {
    minimum,
    from: asking.find((one) => one.minimum === minimum)?.from ?? 'user',
    rounds,
    angles: angles.map((angle) => ({
      angle,
      minimum: Math.max(...asks.map((one) => one.angles[angle] ?? one.minimum ?? 0)),
    })),
  }
}

export interface Look {
  /** Without one, the angle reads the whole change. */
  look?: NonNullable<AngleReview['look']>
  findings: AngleFinding[]
}

/**
 * What an angle does in a round. What it found before goes to the second reviewer again, with the
 * answer of the build, and the reader looks only for what the correction brought.
 */
export function lookOf(
  angle: Angle,
  before: GateReview | undefined,
  /** The files of the change that are different since that round. */
  changed: readonly string[],
): Look {
  const known = before?.scores.find((score) => score.angle === angle.name)
  if (!before || !known || known.score === null) return { findings: [] }
  const touched = changed.length > 0 && touches(angle, changed)
  const findings = before.findings
    .map((finding, index) => ({
      ...finding,
      answer: before.answers.find((answer) => answer.finding === index + 1)?.reason,
    }))
    .filter((finding) => finding.angle === angle.name)
    .map(
      ({ file, line, note, level, answer }, index): AngleFinding => ({
        ...{ number: index + 1, file, line, note, level: level ?? 'important' },
        carried: answer === undefined ? {} : { answer },
        // Nothing was said or done about it, so there is nothing new to judge.
        ...(touched || answer !== undefined ? {} : { verdict: 'confirmed' as const }),
      }),
    )
  if (touched) return { look: 'changes', findings }
  return { look: findings.some(({ verdict }) => !verdict) ? 'answers' : 'kept', findings }
}

/** What a complete review says about the build, and whether another round can follow. */
export function roundOf(
  gate: Gate & Pick<ReviewGate, 'used'>,
  angles: readonly AngleReview[],
  at: Pick<Round, 'review' | 'tree' | 'base'>,
): Round {
  const minimumOf = (name: string) =>
    gate.angles.find(({ angle }) => angle === name)?.minimum ?? gate.minimum
  const scores = angles.map((angle) => ({
    angle: angle.angle,
    score: scoreOf(angle),
    minimum: minimumOf(angle.angle),
    client: angle.client,
    model: angle.model,
    ...(angle.look === 'kept' ? { kept: true as const } : {}),
  }))
  const passed = scores.every(({ score, minimum }) => score !== null && score >= minimum)
  const round = gate.used + 1
  const carried = angles.flatMap(({ findings }) => findings.filter((finding) => finding.carried))
  const closed = carried.some(({ verdict }) => verdict === 'refuted')
  const stopped =
    passed || (round < gate.rounds && (closed || !carried.length))
      ? undefined
      : round >= gate.rounds
        ? 'rounds'
        : 'no progress'
  return {
    ...{ ...at, round, passed, scores },
    findings: resultOf(angles).findings.map(({ file, line, note, angle, level, asks }) => ({
      ...{ file, line, note, angle, level },
      ...(asks ? { asks } : {}),
    })),
    aside: angles.flatMap(({ angle, findings }) =>
      findings
        .filter((finding) => !standing([finding]).length)
        .map(({ file, line, note, level, apart, reason }) => ({
          ...{ file, line, note, angle, level },
          why: apart ? ('apart' as const) : level === 'minor' ? ('minor' as const) : 'refuted',
          ...(reason ? { reason } : {}),
        })),
    ),
    ...(stopped ? { stopped } : {}),
  }
}

/** What a build whose checks passed needs next. */
export type Standing = 'review' | 'correct' | 'stopped' | 'passed'

export function standingOf(
  gate: ReviewGate,
  tree: string,
  /** Whether the change is still the one that was reviewed, such as after a merge of other files. */
  same: boolean,
): Standing {
  if (gate.accepted?.tree === tree) return 'passed'
  const last = gate.reviews.at(-1)
  if (last?.passed && same) return 'passed'
  if (gate.stopped) return 'stopped'
  if (!last || last.tree !== tree) return 'review'
  // The person allowed more rounds, or the build answered what it did not change.
  return last.answers.length ? 'review' : 'correct'
}

/** The rounds that led to the last one, which is what somebody wants to see next to it. */
export function lastSeries<R extends { round: number }>(reviews: readonly R[]): R[] {
  const from = reviews.map(({ round }) => round).lastIndexOf(1)
  return reviews.slice(Math.max(0, from))
}

export const roundsText = (used: number) => `${count(used)} ${used === 1 ? 'round' : 'rounds'}`

/** What the person can do with a build that its review does not let through. */
export const choicesFor = (slug: string, rounds: number) => [
  `wl build start ${slug} --review-rounds ${rounds + 2}  gives it more rounds`,
  `wl review accept ${slug} --note "<why>"  goes on with what is open`,
  `wl drop ${slug} "<why>"  drops the work`,
]

export const stopText = ({
  stopped,
  rounds,
  reviews,
}: Pick<ReviewGate, 'stopped' | 'rounds'> & {
  reviews: readonly { findings: readonly unknown[] }[]
}) => {
  const open = reviews.at(-1)?.findings.length ?? 0
  const left = `${open} ${open === 1 ? 'finding is' : 'findings are'} still open`
  return stopped === 'no progress'
    ? `The last round of its review closed no finding, and ${left}.`
    : `The review used its ${roundsText(rounds)}, and ${left}.`
}

/** The scores that a policy counted, always said as what they are and never as a person's review. */
export const scoresText = (angles: readonly (number | null)[]) =>
  `review by angles ${angles.map((score) => score ?? '–').join(', ') || 'with nothing to look at'}`
