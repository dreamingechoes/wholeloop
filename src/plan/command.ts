// wl plan: each of its forms has a file of its own, which reads its arguments and answers.
import { PUBLISH_USAGE, publishPlan } from '../publication/command.js'
import type { Command } from '../shared/command.js'
import { usageError } from '../shared/errors.js'
import { APPROVE_USAGE, approvePlan } from './approve-command.js'
import { CHECK_USAGE, planCheck } from './budget.js'
import { RESERVE_USAGE, reservePlan } from './reserve-command.js'
import { planReview, REVIEW_USAGE } from './review.js'
import { startPlan } from './start.js'
import { START_USAGE } from './start-args.js'

const USAGE = `${START_USAGE} | ${CHECK_USAGE} | wl plan approve <slug> [--by policy] [--json]`

export const planCommand: Command = {
  summary: 'Start, check, review and approve a spec, or publish a PRD',
  usage: [START_USAGE, CHECK_USAGE, REVIEW_USAGE, RESERVE_USAGE, APPROVE_USAGE, PUBLISH_USAGE],
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return startPlan(rest, io)
    if (sub === 'check') return planCheck(rest, io)
    if (sub === 'review') return planReview(rest, io)
    if (sub === 'reserve') return reservePlan(rest, io)
    if (sub === 'approve') return approvePlan(rest, io)
    if (sub === 'publish') return publishPlan(rest, io)
    throw usageError('Choose start, check, review, reserve, approve or publish.', USAGE)
  },
}
