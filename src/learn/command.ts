// wl learn <slug>: after release, check what the spec's Success section names and record what the
// person decided: keep the change, iterate on it, or remove it (#90). The decision is theirs; wl
// records it with the evidence it had.
import { recordCase, SAID_OPTIONS, saysCase } from '../against/ask.js'
import { BOARD_USAGE, boardCommand } from '../board/command.js'
import { loadRun } from '../build/context.js'
import { startOutcome, startUsage } from '../outcome/start.js'
import { ERROR_KNOWN, ERRORS_LIST, errorsCommandRun } from '../product-errors/command.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { usageError } from '../shared/errors.js'
import { learn } from './learn.js'
import { NEXT_USAGE, nextTaskCommand } from './next-task.js'
import { AGAINST_USAGE, FINAL, METRIC_USAGE, REHEARSAL_USAGE, USAGE } from './options.js'

export const learnCommand: Command = {
  summary: 'Check whether a released change succeeded, and record the decision',
  forms: [
    {
      usage: USAGE,
      schemas: ['learn@1'],
      does: 'Run the success checks of a released change, and record what you decide about it.',
      example: 'wl learn clear-dates --no-wait',
    },
    {
      usage: startUsage('learn'),
      schemas: ['outcome-start@1'],
      does: 'Follow the result of a change that was built without wl.',
      example: 'wl learn start price-page --since 2026-12-01 "People find our prices"',
    },
    {
      name: '--against',
      usage: AGAINST_USAGE,
      schemas: ['case-against@1'],
      does: 'Hear the case against a decision before you take it.',
    },
    {
      name: '--rehearse',
      usage: REHEARSAL_USAGE,
      schemas: ['learn@1'],
      does: 'Run the success checks before the merge, on the preview of the pull request.',
    },
    {
      name: '--metric',
      usage: METRIC_USAGE,
      schemas: ['learn@1'],
      does: 'Record a number that only you can read, before or after the release.',
      example: 'wl learn clear-dates --metric questions-about-dates --value 1',
    },
    {
      name: '--board',
      usage: BOARD_USAGE,
      schemas: ['board@1'],
      does: 'Prepare a board with the numbers of the launch.',
    },
    {
      name: '--errors',
      usage: ERRORS_LIST,
      schemas: ['learn@1'],
      does: 'List the errors that are new since the release.',
    },
    {
      name: '--error',
      usage: ERROR_KNOWN,
      schemas: ['learn@1'],
      does: 'Take an error off that list, because it is not from this change.',
    },
    {
      name: '--next-task',
      usage: NEXT_USAGE,
      schemas: ['learn-task@1'],
      does: 'Show the task that follows a decision to iterate or to remove.',
    },
  ],
  options: {
    'no-wait': 'Run the checks now, without waiting for the deployment.',
    decision: 'What you decide. continue waits for the next reading that the plan has.',
    note: 'Why. A definition that changes needs it too.',
    change: 'The pull request, its address, or a commit of the default branch.',
    since: 'The day when a change without a commit was done, as in 2027-01-31.',
    against: 'The decision that you are about to take.',
    rehearse: 'Run them on the preview. It records no decision.',
    baseline: 'The value is from before the change.',
    metric: 'The metric, as the plan names it. It needs --value.',
    value: 'What it is, with its unit, or no data.',
    redefine: 'The metric whose definition you changed on purpose. It needs --note.',
    board: 'Show the board. With --create, send it to the tool that you connected.',
    create: 'Send it. Without it, wl only shows it.',
    at: 'The address of the board, when you made it by hand.',
    errors: 'Read them from the place that you connected.',
    error: 'The error, by the id of the list.',
    known: 'It was there before, or it comes from something else.',
    'next-task': 'Show it. With --create, send it to where your tasks are.',
  },
  negative: 'A success check did not pass.',
  async run(args, io) {
    if (args[0] === 'start') return startOutcome('learn', args.slice(1), io)
    const { values, positionals } = parse(
      args,
      {
        decision: { type: 'string' },
        note: { type: 'string' },
        json: { type: 'boolean' },
        'no-wait': { type: 'boolean' },
        rehearse: { type: 'boolean' },
        baseline: { type: 'boolean' },
        metric: { type: 'string' },
        value: { type: 'string' },
        redefine: { type: 'string' },
        board: { type: 'boolean' },
        create: { type: 'boolean' },
        'next-task': { type: 'boolean' },
        at: { type: 'string' },
        errors: { type: 'boolean' },
        error: { type: 'string' },
        known: { type: 'boolean' },
        against: { type: 'string' },
        ...SAID_OPTIONS,
      },
      USAGE,
      true,
    )
    if (values.against !== undefined || saysCase(values)) {
      const { against, point, evidence, settles, json, ...others } = values
      if (
        positionals.length > 1 ||
        Object.keys(others).length ||
        (against !== undefined && saysCase(values))
      )
        throw usageError('Ask for a case before the decision, and not with it.', AGAINST_USAGE)
      if (against === undefined)
        return recordCase(positionals[0], { point, evidence, settles, json }, io)
    }
    const against = FINAL.find((option) => option === values.against)
    if (values.against !== undefined && !against)
      throw usageError(`Choose one of ${FINAL.join(', ')}.`, AGAINST_USAGE)
    if (values['next-task']) {
      const { 'next-task': _next, create, json, ...others } = values
      if (positionals.length > 1 || Object.keys(others).length)
        throw usageError('Send the next task separately from readings and decisions.', NEXT_USAGE)
      const found = loadRun(io, positionals[0], NEXT_USAGE, { allowOutside: true })
      return nextTaskCommand(found, { create, json }, io)
    }
    if (values.board || values.create || values.at !== undefined) {
      const { board, create, at, json, ...others } = values
      if (!board || positionals.length > 1 || Object.keys(others).length)
        throw usageError('Follow a board separately from readings and decisions.', BOARD_USAGE)
      return boardCommand(positionals[0], { create, at, json }, io)
    }
    if (values.errors || values.error !== undefined || values.known) {
      const { errors, error, known, note, json, ...others } = values
      if (
        positionals.length > 1 ||
        Object.keys(others).length ||
        (errors && (error || known || note))
      )
        throw usageError(
          'Look at the new errors, or mark one of them, and nothing else.',
          `${ERRORS_LIST} | ${ERROR_KNOWN}`,
        )
      return errorsCommandRun(positionals[0], { errors, error, known, note, json }, io)
    }
    return learn(positionals[0], values, io, against)
  },
}
