// The product errors that the person was already shown, as a decision about a change needs them.
import type { MetricScope } from '../metrics/plan.js'
import type { Reply } from '../person/heard.js'
import { CliError, EXIT } from '../shared/errors.js'
import { quotedLine } from '../shared/text.js'
import type { Heard, RunEvent } from '../state/events.js'
import type { ProductError } from './parse.js'
import { type ErrorOptions, type ErrorView, errorReadings, readErrors } from './read.js'
import { errorsCommand } from './text.js'

/** The error of a command about product errors that cannot go on. The caller throws it. */
export const refuse = (message: string, next: string) => new CliError(message, EXIT.refused, next)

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

/** The refusal for an error that no reading has. */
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
