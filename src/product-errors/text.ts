// How the new errors are said. No errors, no answer and no tracker never read alike.
import { quotedLine } from '../shared/text.js'
import type { ErrorReport } from './read.js'

/** The command that reads the errors of a change. */
export const errorsCommand = (slug: string) => `wl learn ${slug} --errors`
const amount = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`
/** A place is a path. Anything with a space in it is a text that somebody wrote. */
const place = (location: string) => (/\s/.test(location) ? quotedLine(location) : location)

/** `open` adds the address of each error and the reasons of the ones that were marked. */
export function errorLines(report: ErrorReport | undefined, slug: string, open = false): string[] {
  if (!report) return []
  const { since, state, evidence, detail, errors, others, before, known, skipped } = report
  const day = since.slice(0, 10)
  if (state === 'not read')
    return [
      `Ask the person to look for new errors since ${day} in ${detail}. wl does not read them.`,
    ]
  if (state === 'no answer')
    return [`The error tracker did not answer, so new errors since ${day} are unknown. ${detail}`]
  if (state === 'unreadable')
    return [
      `The answer of the error tracker could not be read, so new errors since ${day} are unknown. ${detail}`,
    ]
  const rows = errors.map(({ id, title, count, people, location, touched, url }) => ({
    id,
    title: quotedLine(title),
    seen: `${amount(count, 'time', 'times')}${people === undefined ? '' : `, ${amount(people, 'person', 'people')}`}`,
    where: location ? `${place(location)}${touched ? ' *' : ''}` : '',
    url,
  }))
  const width = (field: 'id' | 'title' | 'seen') =>
    Math.max(...rows.map((row) => row[field].length))
  return [
    errors.length
      ? `New errors since ${day} (${evidence}), with their text quoted from the tracker:`
      : `No new errors since ${day} (${evidence}).`,
    ...rows.flatMap(({ id, title, seen, where, url }) => [
      `  ${id.padEnd(width('id'))}  ${title.padEnd(width('title'))}  ${seen.padEnd(width('seen'))}  ${where}`.trimEnd(),
      ...(open && url ? [`    ${url}`] : []),
    ]),
    ...(errors.some(({ touched }) => touched)
      ? ['* This change touched that file. It is a hint, and not the cause.']
      : []),
    ...(others ? [`And ${others} more that happen less often.`] : []),
    ...(before ? [`Seen before: ${amount(before, 'error', 'errors')}, not shown.`] : []),
    ...(known.length
      ? [
          `Marked as known: ${amount(known.length, 'error', 'errors')}${open ? '.' : ', not shown.'}`,
          ...(open ? known.map(({ id, note }) => `  ${id}: ${note}`) : []),
        ]
      : []),
    ...(skipped ? [`${amount(skipped, 'entry', 'entries')} of the answer could not be read.`] : []),
    ...(errors.length
      ? [
          `When the person says that one is not from this change: wl learn ${slug} --error <id> --known --note "<why>"`,
          `When they ask to fix one: wl plan start <fix> --type fix --after ${slug} --error <id>`,
        ]
      : []),
  ]
}

export const ERRORS_NEXT =
  'Next: ask the person what each new error means, then decide the next step.'
