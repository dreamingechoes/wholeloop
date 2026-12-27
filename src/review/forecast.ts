// What a review from several angles usually costs, from the earlier ones with the same reviewers.
import { ENOUGH, rangeText, usual } from '../cost/forecast.js'
import type { ReviewSession } from '../state/reviews.js'

/** The same questions to the same models. With others, the cost says nothing about this one. */
const kindOf = ({ angles }: ReviewSession) =>
  JSON.stringify(
    (angles ?? []).map(({ angle, client, model, refuter }) => [angle, client, model, refuter]),
  )

/** What such a review usually takes, or how many are missing before it can say it. */
export function reviewOutlook(records: readonly ReviewSession[], asked: ReviewSession): string {
  const kind = kindOf(asked)
  const samples = records.flatMap((record) => {
    if (!record.finished || !record.angles || !record.seconds || kindOf(record) !== kind) return []
    const turns = record.angles.flatMap(({ turns }) => turns)
    // A part with an unknown cost would make the next review look cheap.
    if (turns.some(({ tokens }) => tokens === null)) return []
    return [
      { seconds: record.seconds, tokens: turns.reduce((sum, turn) => sum + (turn.tokens ?? 0), 0) },
    ]
  })
  const many = `${samples.length || 'no'} ${samples.length === 1 ? 'review' : 'reviews'} with these angles`
  return samples.length < ENOUGH
    ? `Usually: not enough to compare yet (${many}, and it takes ${ENOUGH})`
    : `Usually: ${rangeText({
        seconds: usual(samples.map(({ seconds }) => seconds)),
        tokens: usual(samples.map(({ tokens }) => tokens)),
      })} (${many})`
}
