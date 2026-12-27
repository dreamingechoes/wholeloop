// Asks another reader for the case against an option, and records what it says (#528). The person can
// decide with or without it, so nothing that goes wrong here is more than a missing piece of advice.
import { endLeftovers } from '../agent/turn.js'
import type { RunContext } from '../build/context.js'
import { choiceName } from '../run/choice.js'
import { againstChoice, clientAdapter, requireClients } from '../run/clients.js'
import { AGAINST, CHECK, openCase, STEP } from '../run/guard.js'
import { readOnlyTurn } from '../run/reader.js'
import { patience } from '../shared/clock.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { stopGroup } from '../shared/processes.js'
import { type Evidence, isCase, type OpposingCase, type Option } from '../state/opposing-case.js'
import { projectRun } from '../state/project.js'
import { appendEvent, newRunId, readRun, takeRepositoryTask } from '../state/store.js'
import { caseLines } from './lines.js'
import { casePrompt, DOING, LONGEST_POINT, MOST_POINTS, recordCommand } from './prompt.js'

/** One turn over a page of facts. Longer than this, the person is only waiting. */
const LIMIT_MS = 5 * 60 * 1000
const INTERRUPTED = 'It was interrupted.'

const casesOf = (store: string, id: string) => projectRun(readRun(store, id))?.cases ?? []

/** Ends the client of a case whose command is gone, so that it does not write into this one. */
async function settle({ root, store, run }: RunContext, io: Io) {
  for (const { id, working } of casesOf(store, run.id)) {
    if (!working) continue
    if (!(await stopGroup(working)))
      throw new CliError(
        `The client of an interrupted case may still be running (process ${working.pid}).`,
        EXIT.refused,
        'make sure that it has ended, then ask again, or decide without a case.',
      )
    await endLeftovers(root, store, id, io.env)
    appendEvent(store, run.id, root, {
      type: 'decision.case-ended',
      ...{ case: id, seconds: 0, tokens: null, problem: INTERRUPTED },
    })
  }
}

/**
 * The case against an option. A reader that fails gives an empty one with its problem, and the
 * decision goes on.
 */
export async function askAgainst(
  context: RunContext,
  option: Option,
  evidence: readonly Evidence[],
  io: Io,
): Promise<OpposingCase> {
  const { root, store, run } = context
  const usage = `${recordCommand(option, run.slug)} --against ${option}`
  const choice = againstChoice(root, store, io.env)
  requireClients(
    [{ name: 'case against a decision', setting: 'against', choice }],
    io.env,
    usage,
    root,
  )
  const release = takeRepositoryTask(store, root, `case of ${run.slug}`)
  if (!release)
    throw new CliError(
      `Another case about ${run.slug} is being written.`,
      EXIT.refused,
      'wait for it to end, then ask again.',
    )
  try {
    await settle(context, io)
    const id = newRunId('case')
    const { client, model } = choice
    const shown = io.live?.step(`the case against ${DOING[option]}`, () => choiceName(choice))
    const read = await readOnlyTurn({
      adapter: clientAdapter(client, usage),
      ...{ model, prompt: casePrompt(run.slug, option, evidence) },
      ...{ work: root, root, store, env: io.env },
      limit: patience(io.env, 'WHOLELOOP_AGAINST_MS', LIMIT_MS),
      place: { id, home: id },
      marks: { [HEADLESS]: run.id, [STEP]: AGAINST, [CHECK]: id },
      started: ({ pid, process }) =>
        appendEvent(store, run.id, root, {
          type: 'decision.case-started',
          ...{ case: id, option, evidence: [...evidence], client, model, pid },
          ...(process ? { process } : {}),
        }),
    })
    const own = () => casesOf(store, run.id).find((known) => known.id === id)
    const written = own()
    const problem = read.interrupted
      ? INTERRUPTED
      : written?.settles
        ? undefined
        : (read.problem ?? 'It ended without saying what would settle it.')
    if (written)
      appendEvent(store, run.id, root, {
        type: 'decision.case-ended',
        ...{ case: id, seconds: read.seconds, tokens: read.tokens },
        ...(read.session ? { conversation: read.session } : {}),
        ...(problem ? { problem } : {}),
      })
    shown?.end(!problem)
    return (
      own() ?? {
        // Its client could not start, so there is nothing to record.
        ...{ id, option, evidence: [...evidence], points: [], dropped: 0, client, model },
        ...{ at: read.at, seconds: read.seconds, tokens: read.tokens },
        problem: problem ?? 'Its client did not start.',
      }
    )
  } finally {
    release()
  }
}

/** Prints the case, and what comes after it whether there is one or not. */
export function showCase(slug: string, own: OpposingCase, json: boolean, io: Io): number {
  const found = isCase(own)
  const next = found
    ? 'show it to the person as it is, and then ask for their decision with every option.'
    : 'ask the person for their decision without it. A case is only advice.'
  if (json) printJson(io, 'wholeloop/case-against@1', { slug, case: own, next })
  else io.out([...caseLines(own), `Next: ${next}`].join('\n'))
  return found ? EXIT.ok : EXIT.negative
}

interface Said {
  point?: string
  evidence?: string
  settles?: string
  json?: boolean
}

const SAID_USAGE =
  '(--point "<one sentence>" --evidence <number>[,<number>] | --settles "<one sentence>")'
export const SAID_OPTIONS = {
  point: { type: 'string' },
  evidence: { type: 'string' },
  settles: { type: 'string' },
} as const

/** Whether a command records a part of a case, and not the decision of the person. */
export const saysCase = ({ point, evidence, settles }: Said) =>
  point !== undefined || evidence !== undefined || settles !== undefined

/** What the reader records during its turn. */
export function recordCase(slug: string | undefined, said: Said, io: Io): number {
  const { point, evidence = '', settles, json } = said
  const text = (point ?? settles)?.replace(/\s+/g, ' ').trim()
  if (!slug || !text || (point !== undefined) === (settles !== undefined))
    throw usageError('Record one point, or what would settle the question.', SAID_USAGE)
  const open = openCase(io, slug)
  if (!open)
    throw new CliError(
      'Only the reader of a case can record its points, while its turn is open.',
      EXIT.refused,
      `ask for a case with --against <option>, or record the decision of the person.`,
    )
  const { root, store, run, own } = open
  if (text.length > LONGEST_POINT)
    throw usageError(
      `That has ${text.length} characters. Say it in one sentence with at most ${LONGEST_POINT}.`,
      SAID_USAGE,
    )
  const answer = (recorded: boolean, line: string) => {
    if (json) printJson(io, 'wholeloop/case-said@1', { slug, case: own.id, recorded })
    else io.out(line)
    return recorded ? EXIT.ok : EXIT.negative
  }
  if (settles !== undefined) {
    appendEvent(store, run.id, root, {
      type: 'decision.case-settled',
      ...{ case: own.id, settles: text },
    })
    return answer(true, 'Recorded. End the turn now.')
  }
  if (own.points.length >= MOST_POINTS)
    return answer(false, `The case has its ${MOST_POINTS} points. Say what would settle it.`)
  const numbers = [...new Set((evidence.match(/\d+/g) ?? []).map(Number))]
  const known = numbers.filter((number) => own.evidence[number - 1])
  appendEvent(store, run.id, root, {
    type: 'decision.case-point',
    ...{ case: own.id, point: text, evidence: known },
  })
  return known.length
    ? answer(true, `Recorded point ${own.points.length + 1}.`)
    : answer(
        false,
        `Left out: it names none of the ${own.evidence.length} facts. Record it again with --evidence <number>, or leave it.`,
      )
}
