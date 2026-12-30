// What the reviews of a build and of a plan print.

import { qaReport } from '../qa.js'
import {
  acceptedReview,
  angleEntry,
  gateState,
  planReviews,
  reviewResult,
  reviewSession,
} from '../review.js'
import { repositoryRule } from '../rules.js'
import { array, object, oneOf, optional, string } from '../schema.js'
import { strings } from '../shared.js'
import { run } from './common.js'

export const reviewOutputs = {
  'wholeloop/qa@1': object({ report: qaReport }),
  'wholeloop/review@1': object({
    review: reviewSession,
    rules: optional(array(repositoryRule)),
    next: optional(string),
  }),
  'wholeloop/review-angles@1': object({ angles: array(angleEntry), problems: strings }),
  'wholeloop/review-run@2': object({
    review: reviewSession,
    result: reviewResult,
    /** The build that this review holds back, with every round that it had (#523). */
    gate: optional(gateState),
    standing: optional(oneOf('review', 'correct', 'stopped', 'passed')),
    next: optional(string),
  }),
  /** Every angle of the review of a plan, and what follows (#527). */
  'wholeloop/plan-review@2': object({
    ...run,
    review: reviewSession,
    result: reviewResult,
    reviews: planReviews,
    standing: optional(oneOf('review', 'correct', 'question', 'stopped', 'passed')),
    /** What wl added to the open questions of the text. */
    asked: optional(strings),
    next: string,
  }),
  'wholeloop/review-accept@1': object({ ...run, accepted: acceptedReview }),
}
