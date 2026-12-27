// What to do with a spec after its last review.
import type { RunState } from '../state/run-state.js'
import type { PlanReviews, PlanStanding } from './review-gate.js'

/** What to do after a review, for who is in front of it. */
export function nextOf(
  { slug, kind }: Pick<RunState, 'slug' | 'kind'>,
  standing: PlanStanding | null,
  reviews: PlanReviews | undefined,
): string[] {
  const last = reviews?.reviews.at(-1)
  const check = `run wl plan check ${slug} and wl plan review ${slug} again`
  if (standing === null)
    return [
      last?.asked
        ? `ask the person what is now in Open questions, write their answers in the text and run wl plan check ${slug}.`
        : last?.findings.length
          ? `correct what is right in these findings, run wl plan check ${slug} and ask the person to approve it. A review is advice here.`
          : `ask the person to approve it, then run wl plan approve ${slug}.`,
    ]
  if (standing === 'passed')
    return [`ask the person to approve it, then run wl plan approve ${slug}.`]
  if (standing === 'review') return [`wl plan review ${slug}`]
  if (standing === 'question')
    return [
      `ask the person what is now in Open questions. Write their answers in the text, take the questions out, and ${check}.`,
    ]
  if (standing === 'correct')
    return [
      `correct the ${kind === 'initiative' ? 'PRD' : 'spec'} for each finding, and ${check}. Ask the person anything that only they can decide.`,
    ]
  return [
    `wl plan review ${slug} --rounds ${(reviews?.gate?.rounds ?? 0) + 2}  gives it more rounds`,
    `wl plan approve ${slug} --accept "<why>"  approves it with what is open`,
    `wl drop ${slug} "<why>"  drops the work`,
  ]
}
