// What a policy allowed, in a sentence for somebody who has never read one (#685).
import type { Policy } from '../../policy/policy.js'
import { andList } from '../../shared/text.js'

const amount = (value: number, one: string) => `${value} ${value === 1 ? one : `${one}s`}`
const ENDS = {
  planned: 'planning',
  built: 'a checked commit',
  draft: 'a draft for review',
  ready: 'a change ready for review',
  integrated: 'an integration branch',
} as const

/** The limits of a grant in words. It says what it allowed, and not what happened. */
export function allowedText(policy: Policy): string {
  const { until, kinds, paths, forbid, attempts, maxDiff, review } = policy
  const later = (['merge', 'release', 'expose', 'learn'] as const).filter((point) => policy[point])
  return [
    `${andList(kinds)} work in ${paths.includes('.') ? 'the whole project' : andList(paths)}${forbid.length ? ` except ${andList(forbid)}` : ''}, up to ${ENDS[until]}${later.length ? ` and then ${andList(later)}` : ''}.`,
    `Each change could use ${amount(attempts, 'attempt')} and ${amount(maxDiff, 'changed line')}.`,
    review
      ? `Its review had to reach ${review.minimum} from ${andList(review.angles.map(({ angle }) => angle))}.`
      : 'Only a review by a person counted.',
  ].join(' ')
}
