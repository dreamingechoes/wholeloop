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
  forms: [
    {
      usage: START_USAGE,
      schemas: ['plan-start@1'],
      does: 'Open the spec of a change, or the PRD of an initiative, with what is known about it.',
      example: 'wl plan start clear-dates "Show dates as day, month and year"',
    },
    {
      usage: CHECK_USAGE,
      schemas: ['plan-check@1'],
      does: 'Say what the document still needs, and what it has cost.',
      example: 'wl plan check clear-dates',
    },
    {
      usage: REVIEW_USAGE,
      schemas: ['plan-review@1'],
      does: 'Have other readers look for problems in it before you approve it.',
    },
    {
      usage: RESERVE_USAGE,
      schemas: ['plan-reserve@1'],
      does: 'Show, write or decide the checks that whoever builds the change never sees.',
    },
    {
      usage: APPROVE_USAGE,
      schemas: ['plan-approve@1'],
      does: 'Approve the document as it is now. Its build can start.',
      options: { accept: 'Approve it with what its review left open, and say why.' },
      example: 'wl plan approve clear-dates',
    },
    {
      usage: PUBLISH_USAGE,
      schemas: ['plan-publish@1'],
      does: 'Show the milestone and the issues of an approved initiative, or create them.',
    },
  ],
  options: {
    type: 'The kind of change, such as fix or feat, or initiative for a PRD. Without it, the one of its origin, or feat.',
    issue: 'The issue of your tracker that it solves.',
    from: 'The framed problem or the brief that it comes from.',
    after: 'The released change that it corrects or continues.',
    error: 'The new error, of the ones after that release, that it corrects.',
    for: 'The goal that it is an attempt at.',
    lesson: 'The lesson of wl lessons that it adopts.',
    in: 'The initiative that it is a slice of.',
    prd: 'A Markdown file to start the PRD from.',
    guide: 'The guide that the model reads for this step. Without it, the one of its settings.',
    rounds: 'How many reviews it can have in all. Without it, plan-rounds.',
    client: 'The client for this time. Without it, the one of your settings.',
    model: 'The model for this time. Without it, the one of your settings.',
    write: 'Open the file of the reserved checks, to write yours.',
    check: 'Run them on the code of today, to see that they fail without the change.',
    last: 'Show what each one printed the last time.',
    more: 'Let the builder try again after a reserved check stopped it.',
    accept: 'Take the change with that check failing, and say why.',
    by: 'policy, when a policy that you gave approves plans. Without it, it is you.',
    create: 'Create them on the code host. Without it, wl only shows them.',
  },
  negative: 'The document or its review is not good enough yet.',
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
