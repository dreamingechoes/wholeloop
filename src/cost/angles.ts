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

type AngleRow = Value<typeof angleRow>

type Turn = Value<typeof headlessTurn>
const turnKey = ({ review, angle, at }: Pick<Turn, 'review' | 'angle' | 'at'>) =>
  `${review} ${angle} ${at}`

/**
 * The turns of reviews that a person asked for. A headless run has its own in its record, and both
 * can have taken part in one review, so each turn is looked for instead of its run.
 */
export function reviewTurns(records: readonly ReviewSession[], counted: readonly Turn[]): Turn[] {
  const known = new Set(counted.filter(({ review }) => review).map(turnKey))
  return records.flatMap(({ id, plan, angles }) =>
    (angles ?? []).flatMap(({ angle, turns }) =>
      turns
        .map(({ client, model, at, seconds, tokens }) => ({
          ...{ step: plan ? ('plan' as const) : ('build' as const), review: id, angle },
          ...{ at, seconds, tokens, recorded: [], client, model },
        }))
        .filter((turn) => !known.has(turnKey(turn))),
    ),
  )
}

/**
 * One row for each question with each model. A turn without a known cost makes the tokens of its
 * row unknown.
 */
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

/**
 * What each question cost with each model, as the terminal tells it, with what the rows cannot say.
 */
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
