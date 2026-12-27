// Record the person's answer and return. The watch resumes the run with it at its next pass, so
// answering costs the person one command and not the length of a turn.
import { loadRun } from '../build/context.js'
import { ownTerminal } from '../run/guard.js'
import { replyProblem } from '../run/reply.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { factoryStanding } from '../state/factory.js'
import { appendEvent, newRunId, readRun } from '../state/store.js'
import { answerNext, standing, stopText, takenByFactory } from './escalation.js'
import { GO_ON, goesOn } from './task-now.js'

const USAGE = 'wl answer <slug> "<answer>" [--json]'

/** Record an answer the caller has established as the person's. The command checks the terminal. */
export function recordAnswer(io: Io, slug: string, text: string) {
  const { root, store, run, work } = loadRun(io, slug, USAGE)
  const events = readRun(store, run.id)
  const { stop } = standing(run, events)
  if (!takenByFactory(run))
    throw new CliError(
      `The factory did not take ${slug}, so no watch will resume it.`,
      EXIT.refused,
      `answer it with wl run ${slug} --reply "<answer>".`,
    )
  if (!stop)
    throw new CliError(
      `${slug} is not waiting for you.`,
      EXIT.refused,
      'look at it with wl status.',
    )
  const watched = () => {
    const factory = factoryStanding(store, root)
    const watching = Boolean(factory?.phase === 'running' && factory.watch && !factory.watch.stale)
    return {
      watching,
      next: watching
        ? `The watch resumes ${slug} at its next pass${factory?.watch?.nextPass ? `, at ${factory.watch.nextPass}` : ''}.`
        : 'No watch is running. Start one with wl factory --watch to resume it.',
    }
  }
  const id = newRunId('answer')
  if (stop.task) {
    if (!goesOn(text))
      throw new CliError(
        `Its task changed, so the answer is ${GO_ON} or nothing.`,
        EXIT.refused,
        answerNext(slug, stop.next),
      )
    appendEvent(store, run.id, root, { type: 'task.accepted', task: stop.task })
    return { run: run.id, slug, answer: id, question: stop.message, ...watched() }
  }
  const problem = replyProblem(run, events, text, work)
  if (problem)
    throw new CliError(
      stop.reason === 'person'
        ? problem
        : `${slug} stopped for a cause an answer does not resolve: ${stop.message}`,
      EXIT.refused,
      answerNext(slug, stop.next),
    )
  appendEvent(store, run.id, root, { type: 'factory.answered', id, text })
  return {
    run: run.id,
    slug,
    answer: id,
    question: stopText(run, stop),
    ...watched(),
  }
}

export const answerCommand: Command = {
  summary: 'Answer a parked run, for the factory watch to resume it',
  forms: [
    {
      usage: USAGE,
      schemas: ['answer@1'],
      does: 'Answer what a stopped piece of work asked. The factory goes on with it at its next look.',
      example: 'wl answer invoices-show-month-as-number "Yes, with its whole name"',
    },
  ],
  options: { '<answer>': 'Your answer. Only from your own terminal, because it is a decision.' },
  async run(args, io) {
    const {
      values,
      positionals: [slug, answer, ...extra],
    } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
    if (!slug || !answer?.trim() || extra.length)
      throw usageError('Name one slug and give one quoted answer.', USAGE)
    ownTerminal(io)
    const report = recordAnswer(io, slug, answer)
    if (values.json) printJson(io, 'wholeloop/answer@1', report)
    else io.out(`Recorded your answer to: ${report.question}\n${report.next}`)
    return EXIT.ok
  },
}
