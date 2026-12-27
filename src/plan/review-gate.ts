// What a plan needs from its review before somebody approves it (#527). Pure, and read from the
// recorded rounds, so neither the session nor a reviewer can say that a text passed.
import type { planReviews, planRound } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import { roundOf } from '../review/gate.js'
import type { AngleFinding, AngleReview } from '../review/score.js'

export type PlanRound = Value<typeof planRound>
export type PlanReviews = Value<typeof planReviews>

/** The place that every finding has: the review is about the text, and the note names the code. */
export const PLAN_FILE = 'spec.md'

/** What a text that passed wl plan check needs next. */
export type PlanStanding = 'review' | 'correct' | 'question' | 'stopped' | 'passed'

/**
 * Where the review of this exact text is, or null when the plan needs none. A text that changed
 * after it passed has to be reviewed again.
 */
export function planStanding(state: PlanReviews | undefined, hash: string): PlanStanding | null {
  if (!state?.gate) return null
  const last = state.reviews.at(-1)
  if (last?.passed && last.hash === hash) return 'passed'
  // wl wrote the questions in the text, and only an answer changes it again.
  if (last?.asked === hash) return 'question'
  if (state.stopped) return 'stopped'
  return last?.hash === hash ? 'correct' : 'review'
}

/** The questions of the last round that only the person can answer. */
export const asksOf = (round: Pick<PlanRound, 'findings'> | undefined): string[] => [
  ...new Set((round?.findings ?? []).flatMap(({ asks }) => (asks ? [asks] : []))),
]

/**
 * What an angle starts a round with. The text changed, so it reads it again, and a second reviewer
 * says whether what it found before is solved.
 */
export const carriedInto = (round: PlanRound | undefined, name: string): AngleFinding[] =>
  (round?.findings ?? [])
    .filter(({ angle }) => angle === name)
    .map(({ file, line, note, level, asks }, index) => ({
      ...{ number: index + 1, file, line, note, level: level ?? 'important' },
      ...(asks ? { asks } : {}),
      carried: {},
    }))

/** What a complete review says about the text, and whether another round can follow by itself. */
export function planRoundOf(
  state: PlanReviews | undefined,
  angles: readonly AngleReview[],
  at: Pick<PlanRound, 'review' | 'hash' | 'commit' | 'skipped'>,
  /** Nobody will answer, so a question is one more thing for the plan to correct. */
  alone = false,
): PlanRound {
  const gate = state?.gate
  const {
    tree: _tree,
    base: _base,
    ...round
  } = roundOf(
    {
      ...(gate ?? { minimum: 0, from: 'user', rounds: Number.POSITIVE_INFINITY, angles: [] }),
      used: state?.used ?? 0,
    },
    angles,
    { review: at.review, tree: at.hash, base: at.commit },
  )
  const { passed, stopped, scores, ...rest } = round
  return {
    ...rest,
    ...at,
    ...(gate ? { passed } : {}),
    scores: scores.map(({ angle, score, minimum, client, model, waits }) => ({
      ...{ angle, score, client, model },
      ...(waits ? { waits } : {}),
      ...(gate ? { minimum } : {}),
    })),
    // A round that ends in a question waits for the person, who then changes what there is to review.
    ...(gate && stopped && (alone || !asksOf(rest).length) ? { stopped } : {}),
  }
}

const HEADING = /^##\s+Open questions\s*$/i
const NOTHING = /^(?:none\.?|n\/a(?:\s*—.*)?)$/i

/** The text with each question under Open questions, which every approval already looks at. Pure. */
export function withQuestions(text: string, questions: readonly string[]): string {
  const lines = text.replace(/\n+$/, '').split('\n')
  const known = new Set(lines.map((line) => line.replace(/^\s*[-*]\s*/, '').trim()))
  const added = questions.filter((question) => !known.has(question)).map((one) => `- ${one}`)
  if (!added.length) return text
  const heading = lines.findIndex((line) => HEADING.test(line))
  if (heading < 0) return `${[...lines, '', '## Open questions', ...added].join('\n')}\n`
  const after = lines.findIndex((line, index) => index > heading && /^##?\s/.test(line))
  const end = after < 0 ? lines.length : after
  const own = lines
    .slice(heading + 1, end)
    .filter((line) => line.trim() && !NOTHING.test(line.trim()))
  return `${[
    ...lines.slice(0, heading + 1),
    ...own,
    ...added,
    ...(after < 0 ? [] : ['', ...lines.slice(end)]),
  ].join('\n')}\n`
}
