// What a source prints is data from outside, and anybody who uses a product can write in it. It is
// judged whole and cut to plain lines before anything is recorded, compared or shown (#551).

import type { Value } from '../contracts/schema.js'
import type { signal } from '../contracts/signals.js'
import { jsonEntries } from '../shared/json-entries.js'
import { withoutSecrets } from '../shared/secrets.js'
import { ANSI, oneLine } from '../shared/text.js'
import { webUrl } from '../shared/web-url.js'

export type Signal = Value<typeof signal>
export type Reported = Omit<Signal, 'foundAt'>

const TEXT = 120
const PLACE = 200
const LABEL = 60
const LABELS = 20
const DETAILS = 4000
/** An identifier goes into the commands that wl prints, so it holds nothing that a shell reads. */
export const SIGNAL_ID = /^\w[\w.:/@+-]{0,99}$/

const amount = (value: unknown) => {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0
    ? number
    : undefined
}

const moment = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return undefined
  const time = Date.parse(value)
  return Number.isNaN(time) ? undefined : new Date(time).toISOString()
}

/** Several lines, without colours, controls or characters that reorder them. */
const plain = (text: string) =>
  text
    .replace(ANSI, '')
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/\t/g, '  ').replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu, ''))
    .join('\n')
    .trim()
    .slice(0, DETAILS)

function readEntry(entry: unknown, env: NodeJS.ProcessEnv, where: string): Reported | string {
  if (!entry || typeof entry !== 'object') return `${where} is not an object.`
  const raw = entry as Record<string, unknown>
  const given = (name: string) => {
    const value = raw[name]
    return value === null || value === '' ? undefined : value
  }
  const line = (value: unknown, limit: number) =>
    typeof value === 'string' ? oneLine(withoutSecrets(value, env), limit) : ''
  // A tracker calls it number, and one command can serve a queue too.
  const named = given('id') ?? given('number')
  const id = typeof named === 'string' || typeof named === 'number' ? String(named) : ''
  if (!SIGNAL_ID.test(id))
    return `${where} needs an id that is always the same, with letters, digits and . _ : / @ + - signs.`
  if (typeof raw.title !== 'string') return `The signal ${id} needs a title.`
  // Somebody can cause a failure whose message is empty, and that must not hide all the others.
  const title = line(raw.title, TEXT) || '(no title)'
  const wrong = (name: string, needs: string) => `The ${name} of the signal ${id} is not ${needs}.`
  const [count, people] = [amount(given('count')), amount(given('people'))]
  if (given('count') !== undefined && count === undefined) return wrong('count', 'a whole number')
  if (given('people') !== undefined && people === undefined)
    return wrong('people', 'a whole number')
  const [firstSeen, lastSeen] = [moment(given('firstSeen')), moment(given('lastSeen'))]
  if (given('firstSeen') !== undefined && !firstSeen) return wrong('firstSeen', 'an ISO date')
  if (given('lastSeen') !== undefined && !lastSeen) return wrong('lastSeen', 'an ISO date')
  const link = (value: unknown) => (typeof value === 'string' ? webUrl(value)?.href : undefined)
  const url = link(given('url'))
  if (given('url') !== undefined && !url) return wrong('url', 'an HTTP link')
  const written = given('labels') ?? []
  const labels = Array.isArray(written)
    ? written.map((label) => line(typeof label === 'string' ? label : label?.name, LABEL))
    : ['']
  if (labels.some((label) => !label)) return wrong('labels', 'a list of names')
  const known = given('task')
  const task = link(known) ?? (typeof known === 'number' ? String(known) : line(known, PLACE))
  if (known !== undefined && !task) return wrong('task', 'an id or a link')
  const location = line(given('location'), PLACE)
  // The text of an issue is its details. It is long and private in the same way.
  const text = given('details') ?? given('body')
  const details = typeof text === 'string' ? plain(withoutSecrets(text, env)) : ''
  return {
    id,
    title,
    ...(count === undefined ? {} : { count }),
    ...(people === undefined ? {} : { people }),
    ...(firstSeen ? { firstSeen } : {}),
    ...(lastSeen ? { lastSeen } : {}),
    ...(location ? { location } : {}),
    ...(url ? { url: withoutSecrets(url, env) } : {}),
    ...(labels.length ? { labels: [...new Set(labels)].slice(0, LABELS) } : {}),
    ...(task ? { task } : {}),
    ...(details ? { details } : {}),
  }
}

/** A list, one object per line, or the list inside `errors`, which is what errors.read accepts. */
function entriesOf(text: string): unknown[] | null {
  const entries = jsonEntries(text)
  const [only] = entries ?? []
  if (entries?.length === 1 && only && typeof only === 'object') {
    const { errors } = only as { errors?: unknown }
    if (Array.isArray(errors)) return errors
  }
  if (entries) return entries
  try {
    const { errors } = JSON.parse(text) as { errors?: unknown }
    return Array.isArray(errors) ? errors : null
  } catch {
    return null
  }
}

/** The signals of an answer, or what is wrong with it. One that is wrong refuses all of them. */
export function parseSignals(text: string, env: NodeJS.ProcessEnv = {}): Reported[] | string {
  const entries = entriesOf(text)
  if (!entries) return 'It has to print a JSON list, or one JSON object per line.'
  const found = new Map<string, Reported>()
  for (const [index, entry] of entries.entries()) {
    const read = readEntry(entry, env, `Signal number ${index + 1}`)
    if (typeof read === 'string') return read
    const prior = found.get(read.id)
    if (prior && JSON.stringify(prior) !== JSON.stringify(read))
      return `The signal ${read.id} appears twice with different contents.`
    found.set(read.id, read)
  }
  return [...found.values()]
}
