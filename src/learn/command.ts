// wl learn <slug>: after release, check what the spec's Success section names and record what the
// person decided: keep the change, iterate on it, or remove it (#90). The decision is theirs; wl
// records it with the evidence it had.
import { recordCase, SAID_OPTIONS, saysCase } from '../against/ask.js'
import { BOARD_USAGE, boardCommand } from '../board/command.js'
import { loadRun } from '../build/context.js'
import { startOutcome, startUsage } from '../outcome/start.js'
import { ERRORS_USAGE, errorsCommandRun } from '../product-errors/command.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { usageError } from '../shared/errors.js'
import { learn } from './learn.js'
import { NEXT_USAGE, nextTaskCommand } from './next-task.js'
import { AGAINST_USAGE, FINAL, METRIC_USAGE, REHEARSAL_USAGE, USAGE } from './options.js'

export const learnCommand: Command = {
  summary: 'Check whether a released change succeeded, and record the decision',
  usage: [
    USAGE,
    startUsage('learn'),
    AGAINST_USAGE,
    REHEARSAL_USAGE,
    METRIC_USAGE,
    BOARD_USAGE,
    ERRORS_USAGE,
    NEXT_USAGE,
  ],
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
          ERRORS_USAGE,
        )
      return errorsCommandRun(positionals[0], { errors, error, known, note, json }, io)
    }
    return learn(positionals[0], values, io, against)
  },
}
