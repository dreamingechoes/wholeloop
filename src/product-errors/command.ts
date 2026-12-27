// wl learn <slug> --errors shows the new errors at this moment, and --error marks one as known. Both
// leave the decision about the release alone.
import { loadRun, requireOneRelease } from '../build/context.js'
import { requireReply, UNHEARD_LINE } from '../person/heard.js'
import { EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { appendEvent, readRun } from '../state/store.js'
import { reached } from './reach.js'
import { type ErrorView, errorBinding, errorReadings, readErrors, reportOf } from './read.js'
import { refuse, shownError, unknownError } from './shown.js'
import { ERRORS_NEXT, errorLines } from './text.js'

export const ERRORS_LIST = 'wl learn <slug> --errors [--json]'
export const ERROR_KNOWN = 'wl learn <slug> --error <id> --known --note "<why>" [--json]'
const ERRORS_USAGE = `${ERRORS_LIST} | ${ERROR_KNOWN}`

interface Options {
  errors?: boolean
  error?: string
  known?: boolean
  note?: string
  json?: boolean
}

/**
 * `wl learn <slug> --errors`. An error leaves the list only after a person saw it and gave a
 * reason.
 */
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
    const { heard, reply } = requireReply(history, root, io)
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
