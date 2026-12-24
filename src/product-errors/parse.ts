// The text of an error can come from anybody who uses the product. It is cut to one plain line here,
// before anything is recorded or printed, and only the fields that wl shows are kept (#503).
import type { productError } from '../contracts/product-errors.js'
import type { Value } from '../contracts/schema.js'
import { atPath } from '../integrations/tool-value.js'
import { withoutSecrets } from '../shared/secrets.js'
import { oneLine } from '../shared/text.js'
import { webUrl } from '../shared/web-url.js'

export type ProductError = Value<typeof productError>
export type Fields = Readonly<Record<string, string>>

const TEXT = 120
/** An identifier goes into the commands that wl prints, so it holds nothing that a shell reads. */
const ID = /^\w[\w.:/-]{0,79}$/

function amount(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0
    ? number
    : undefined
}

/** A date without a time is the end of its day, so an error of the day of the release is not lost. */
function moment(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return undefined
  const time = Date.parse(value.length === 10 ? `${value}T23:59:59.999Z` : value)
  return Number.isNaN(time) ? undefined : new Date(time).toISOString()
}

function readEntry(entry: unknown, fields: Fields, env: NodeJS.ProcessEnv): ProductError | null {
  const field = (name: string) => atPath(entry, `$.${fields[name] ?? name}`)
  const line = (value: unknown) =>
    typeof value === 'string' ? oneLine(withoutSecrets(value, env), TEXT) : ''
  const id = String(field('id') ?? '')
  const title = line(field('title'))
  const count = amount(field('count'))
  const firstSeen = moment(field('firstSeen'))
  if (!ID.test(id) || !title || count === undefined || !firstSeen) return null
  const people = amount(field('people'))
  const location = line(field('location'))
  const address = field('url')
  const url = typeof address === 'string' ? webUrl(address)?.href : undefined
  return {
    id,
    title,
    count,
    firstSeen,
    ...(people === undefined ? {} : { people }),
    ...(location ? { location } : {}),
    ...(url ? { url: withoutSecrets(url, env) } : {}),
  }
}

/** The errors of an answer, the most frequent first, or the reason why it cannot be read. */
export function parseErrors(
  answer: unknown,
  fields: Fields = {},
  env: NodeJS.ProcessEnv = {},
): { errors: ProductError[]; skipped: number } | string {
  let value = answer
  if (typeof value === 'string')
    try {
      value = JSON.parse(value)
    } catch {
      return 'It is not JSON.'
    }
  const list = Array.isArray(value) ? value : atPath(value, '$.errors')
  if (!Array.isArray(list)) return 'It has no list of errors.'
  const read = list.map((entry) => readEntry(entry, fields, env))
  const errors = [
    ...new Map(read.flatMap((error) => (error ? [[error.id, error] as const] : []))).values(),
  ].sort(
    (a, b) =>
      b.count - a.count ||
      (b.people ?? 0) - (a.people ?? 0) ||
      a.firstSeen.localeCompare(b.firstSeen),
  )
  const skipped = read.filter((error) => !error).length
  return list.length && !errors.length
    ? 'No entry has an id, a title, a count and the date of firstSeen.'
    : { errors, skipped }
}

/** The files at the place that a tracker names, which can be an address or have a line number. */
export function filesAt(files: readonly string[], location: string | undefined): string[] {
  const place = (location ?? '')
    .replace(/^[a-z][\w+.-]*:\/{2,}/i, '')
    .replace(/[?#].*$/, '')
    .replace(/(?::\d+)+$/, '')
    .replace(/^(?:\.?\/)+/, '')
  if (!place) return []
  const ends = (long: string, short: string) => short.includes('/') && long.endsWith(`/${short}`)
  return files.filter((file) => file === place || ends(file, place) || ends(place, file))
}
