// Record the person's answer and return. The watch resumes the run with it at its next pass, so
// answering costs the person one command and not the length of a turn.
import { loadRun } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { ownTerminal } from '../run/guard.js'
import { replyProblem } from '../run/reply.js'
import { factoryStanding } from '../state/factory.js'
import { appendEvent, newRunId, readRun } from '../state/store.js'
import { answerNext, standing, stopText, takenByFactory } from './escalation.js'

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
  const problem = replyProblem(run, events, text, work)
  if (problem)
    throw new CliError(
      stop.reason === 'person'
        ? problem
        : `${slug} stopped for a cause an answer does not resolve: ${stop.message}`,
      EXIT.refused,
      answerNext(slug, stop.next),
    )
  const id = newRunId('answer')
  appendEvent(store, run.id, root, { type: 'factory.answered', id, text })
  const factory = factoryStanding(store, root)
  const watching = Boolean(factory?.phase === 'running' && factory.watch && !factory.watch.stale)
  return {
    run: run.id,
    slug,
    answer: id,
    question: stopText(run, stop),
    watching,
    next: watching
      ? `The watch resumes ${slug} at its next pass${factory?.watch?.nextPass ? `, at ${factory.watch.nextPass}` : ''}.`
      : 'No watch is running. Start one with wl factory --watch to resume it.',
  }
}

export const answerCommand: Command = {
  summary: 'Answer a parked run, for the factory watch to resume it',
  usage: [USAGE],
  async run(args, io) {
    const {
      values,
      positionals: [slug, answer, ...extra],
    } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
    if (!slug || !answer?.trim() || extra.length)
      throw usageError('Name one slug and give one quoted answer.', USAGE)
    ownTerminal(io.env)
    const report = recordAnswer(io, slug, answer)
    if (values.json) printJson(io, 'wholeloop/answer@1', report)
    else io.out(`Recorded your answer to: ${report.question}\n${report.next}`)
    return EXIT.ok
  },
}
