// What each question of a review is worth (#521): what it found, what of that was refuted, and what it
// cost. It cannot count a problem that nobody found.
import type { headlessTurn } from '../contracts/headless.js'
import type { angleRow } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import { challenged } from '../review/score.js'
import { choiceName } from '../run/choice.js'
import { count } from '../shared/count.js'
import type { ReviewSession } from '../state/reviews.js'
import { ENOUGH } from './forecast.js'

export type AngleRow = Value<typeof angleRow>

/** The turns of reviews that a person asked for. Those of a run are in its own record already. */
export const reviewTurns = (records: readonly ReviewSession[]): Value<typeof headlessTurn>[] =>
  records.flatMap(({ id, run, angles }) =>
    run
      ? []
      : (angles ?? []).flatMap(({ angle, turns }) =>
          turns.map(({ client, model, at, seconds, tokens }) => ({
            step: 'build' as const,
            review: id,
            angle,
            at,
            seconds,
            tokens,
            recorded: [],
            client,
            model,
          })),
        ),
  )

export function angleRows(records: readonly ReviewSession[]): AngleRow[] {
  const rows = new Map<string, AngleRow>()
  for (const { angles } of records)
    for (const { angle, client, model, read, findings, turns } of angles ?? []) {
      if (!turns.length) continue
      const key = JSON.stringify([angle, client, model])
      const row = rows.get(key) ?? {
        angle,
        client,
        model,
        reviews: 0,
        confirmed: 0,
        refuted: 0,
        unsure: 0,
        minor: 0,
        tokens: 0,
        seconds: 0,
      }
      const looked = challenged(findings)
      if (read) row.reviews += 1
      for (const verdict of ['confirmed', 'refuted', 'unsure'] as const)
        row[verdict] += looked.filter((finding) => finding.verdict === verdict).length
      row.minor += findings.filter(({ level, apart }) => level === 'minor' && !apart).length
      for (const { tokens, seconds } of turns) {
        row.tokens = row.tokens === null || tokens === null ? null : row.tokens + tokens
        row.seconds += seconds
      }
      rows.set(key, row)
    }
  return [...rows.values()].sort((a, b) => a.angle.localeCompare(b.angle) || b.reviews - a.reviews)
}

export function angleRowLines(
  rows: readonly AngleRow[],
  duration: (seconds: number) => string,
): string[] {
  if (!rows.length)
    return ['No review from several angles is recorded here. wl review run <target> makes one.']
  return [
    ...rows.map(
      ({ angle, reviews, confirmed, refuted, unsure, minor, tokens, seconds, ...choice }) => {
        const cost = `${tokens === null ? 'unknown' : count(tokens)} output tokens and ${duration(seconds)}`
        return `${angle}, ${choiceName(choice)}: ${confirmed} confirmed, ${refuted} refuted, ${unsure} unsure and ${minor} minor in ${reviews} ${reviews === 1 ? 'review' : 'reviews'}, for ${cost}${reviews < ENOUGH ? `. Too few to tell, it takes ${ENOUGH}` : ''}.`
      },
    ),
    'What no angle found is not counted here, so a low number can also mean a good change.',
  ]
}
