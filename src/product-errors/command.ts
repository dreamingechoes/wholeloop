// wl learn <slug> --errors shows the new errors at this moment, and --error marks one as known. Both
// leave the decision about the release alone.
import { loadRun, requireOneRelease } from '../build/context.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import type { MetricScope } from '../metrics/plan.js'
import { type Reply, requireReply, UNHEARD_LINE } from '../shared/heard.js'
import { quotedLine } from '../shared/text.js'
import type { Heard, RunEvent } from '../state/events.js'
import { appendEvent, readRun } from '../state/store.js'
import type { ProductError } from './parse.js'
import { reached } from './reach.js'
import {
  type ErrorOptions,
  type ErrorView,
  errorBinding,
  errorReadings,
  readErrors,
  reportOf,
} from './read.js'
import { ERRORS_NEXT, errorLines, errorsCommand } from './text.js'

export const ERRORS_USAGE =
  'wl learn <slug> --errors [--json] | wl learn <slug> --error <id> --known --note "<why>" [--json]'

interface Options {
  errors?: boolean
  error?: string
  known?: boolean
  note?: string
  json?: boolean
}
const refuse = (message: string, next: string) => new CliError(message, EXIT.refused, next)

/** The first reading that had an error, and what the latest one says about it. */
export function shownError(history: readonly RunEvent[], id: string) {
  const readings = errorReadings(history).flatMap((event) => {
    const error = event.reading.errors.find((candidate) => candidate.id === id)
    return error ? [{ event, error }] : []
  })
  const [first, latest] = [readings[0], readings.at(-1)]
  return first && latest
    ? { error: latest.error, until: history.slice(0, history.indexOf(first.event) + 1) }
    : null
}

export const unknownError = (slug: string, id: string) =>
  refuse(
    `No reading of the new errors of ${slug} has ${quotedLine(id)}.`,
    `read them with ${errorsCommand(slug)}, and use an identifier from the list.`,
  )

/** The person decides with every new error in view. The reading is recorded, so it asks once. */
export async function errorsForDecision(
  scope: MetricScope,
  options: Omit<ErrorOptions, 'decision'>,
  { heard, reply, show }: { heard?: Heard | null; reply?: Reply; show: string },
): Promise<ErrorView | null> {
  const view = await readErrors(scope, { ...options, decision: { reply } })
  const [first, ...rest] = view?.unseen ?? []
  if (heard === 'yes' && first)
    throw refuse(
      `The person has not seen ${rest.length ? 'these new errors' : 'this new error'}: ${named(first)}${rest.length ? `, and ${rest.length} more` : ''}.`,
      `show the new errors to the person with ${show}, and ask for their decision again.`,
    )
  return view
}
const named = ({ id, title }: ProductError) => `${id} ${quotedLine(title)}`

export async function errorsCommandRun(
  slug: string | undefined,
  { error, known, note: why, json }: Options,
  io: Io,
): Promise<number> {
  const note = why?.trim()
  if ((error !== undefined || known || why !== undefined) && !(error && known && note))
    throw usageError('Name the error, and say why it is known with --note.', ERRORS_USAGE)
  const scope = loadRun(io, slug, ERRORS_USAGE, { allowOutside: true })
  const { root, store, run } = scope
  requireOneRelease(run, 'wl learn')
  const print = (report: ErrorView['report'] | null, lines: string[]) => {
    if (json)
      printJson(io, 'wholeloop/learn@1', {
        run: run.id,
        slug: run.slug,
        success: [],
        decision: null,
        note: null,
        ...(report ? { errors: report } : {}),
      })
    else io.out(lines.join('\n'))
    return EXIT.ok
  }
  if (error && note) {
    const history = readRun(store, run.id)
    if (!shownError(history, error)) throw unknownError(run.slug, error)
    const { heard, reply } = requireReply(history, root, io.env)
    const marked = { id: error, note }
    appendEvent(store, run.id, root, {
      type: 'errors.known',
      error: marked,
      heard,
      ...(reply ? { replyAt: reply.at } : {}),
    })
    const all = [...(run.knownErrors ?? []).filter(({ id }) => id !== error), marked]
    const latest = errorReadings(history).at(-1)
    return print(latest ? reportOf(latest.reading, all, reached(scope).files) : null, [
      `${error} is known and leaves the list: ${note}`,
      ...(heard === 'unknown' ? [UNHEARD_LINE] : []),
    ])
  }
  if (!errorBinding(scope))
    throw refuse(
      'No error tracker is bound, so wl cannot see new errors.',
      'bind one with wl config bind errors.read command "<command>", or a tool or a person.',
    )
  const open = run.rollout && run.rollout.due !== 'complete'
  const view = await readErrors(scope, {
    env: io.env,
    ...(open ? { period: `rollout:${run.rollout?.steps.at(-1)?.id ?? 'start'}` } : {}),
  })
  if (!view)
    throw refuse(
      `${run.slug} has not reached anybody yet, so no error can be new.`,
      run.merge || run.rollout
        ? `apply its first step with wl rollout ${run.slug}.`
        : 'wl next shows how to go on with this work.',
    )
  return print(view.report, [
    ...errorLines(view.report, run.slug, true),
    ...(view.report.errors.length ? [ERRORS_NEXT] : []),
  ])
}
