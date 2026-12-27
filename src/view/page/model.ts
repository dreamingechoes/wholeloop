// What the page shows and how it says it, without the document, so that it can be tested anywhere.
import type { ViewReport } from '../report.js'

export type Work = ViewReport['work'][number]
export type Result = ViewReport['results'][number]
export type Factory = ViewReport['factory'][number]
export type Goal = NonNullable<ViewReport['goals']>[number]
export type Metric = Result['metrics'][number]

/** What the page is written with: the report, and the work that it starts at. */
export type PageData = ViewReport & { start?: string }

export const GROUPS = [
  ['waiting', 'Needs your answer'],
  ['stopped', 'Stopped'],
  ['working', 'Working now'],
  ['review', 'Ready for you to review'],
  ['other', 'Everything else'],
] as const

/** Whether this work goes on only when the person does something. */
export const needsYou = ({ group }: Work) => group === 'waiting' || group === 'stopped'

export const FILTERS = [
  { key: '', label: 'All', of: () => true },
  { key: 'needs', label: 'Needs you', of: needsYou },
  { key: 'working', label: 'Working', of: ({ group }: Work) => group === 'working' },
  { key: 'review', label: 'To review', of: ({ group }: Work) => group === 'review' },
] as const
export type Filter = (typeof FILTERS)[number]['key']

export interface Looking {
  project: string
  filter: Filter
  search: string
}

/** A number with its noun, in singular or plural. */
export const amount = (value: number, one: string, many = `${one}s`) =>
  `${value} ${value === 1 ? one : many}`

/** What the project and the search leave, which the counts of the filter are about. */
export const found = (work: readonly Work[], { project, search }: Looking) => {
  const words = search.trim().toLowerCase()
  return work.filter(
    (item) =>
      (!project || item.project === project) &&
      (!words ||
        [item.title, item.slug, item.project, item.says].join(' ').toLowerCase().includes(words)),
  )
}

/** What the chosen filter and the search leave. */
export const shown = (work: readonly Work[], looking: Looking) =>
  found(work, looking).filter(FILTERS.find(({ key }) => key === looking.filter)?.of ?? (() => true))

/** The title of the list, which answers what the person came to ask. */
export function heading(items: readonly Work[], { filter, search }: Looking): string {
  const count = items.length
  if (search.trim()) return amount(count, 'result')
  if (filter === 'working') return count ? `${count} working now` : 'Nothing is working now'
  if (filter === 'review')
    return count ? `${count} ready for you to review` : 'Nothing to review now'
  const needing = items.filter(needsYou).length
  return needing ? `${amount(needing, 'thing needs', 'things need')} you` : 'Nothing needs you now'
}

/** How long before another moment something was, in one unit. */
export function ago(at: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000))
  if (minutes < 1) return 'less than a minute'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours} h` : amount(Math.round(hours / 24), 'day')
}

const HOUR = 3_600_000
/** Set once what the page says can be another thing by now. */
export const oldNote = (readAt: string, now: number): string | null =>
  now - Date.parse(readAt) < HOUR ? null : `This was read ${ago(readAt, now)} ago.`

const two = (value: number) => `${value}`.padStart(2, '0')
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')

/** The hour where the person is, and not the one of the record. */
export const clock = (at: string) => {
  const date = new Date(at)
  return `${two(date.getHours())}:${two(date.getMinutes())}`
}
/** The hour alone for the day of the reading, and the day too for any other. */
export function moment(at: string, readAt: string): string {
  const date = new Date(at)
  if (date.toDateString() === new Date(readAt).toDateString()) return clock(at)
  const year = date.getFullYear() === new Date(readAt).getFullYear() ? '' : ` ${date.getFullYear()}`
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${year}${year ? '' : ` ${clock(at)}`}`
}

/** Tokens in a few characters, for a column. */
export function tokensText(tokens: number): string {
  if (tokens < 1000) return `${tokens}`
  const thousands = (tokens / 1000).toFixed(tokens < 100_000 ? 1 : 0)
  return thousands === '1000' || tokens >= 1_000_000
    ? `${(tokens / 1_000_000).toFixed(1)}M`
    : `${thousands}k`
}

/** A time in a few characters, for a column. */
export function duration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`
}

/** A long unit is said once, next to the name of the metric. */
const shortUnit = (unit: string | undefined) => unit === '%' || (unit && unit.length <= 3)
const plain = (value: number) => `${Number(value.toPrecision(5))}`

/** A number with its unit. One that is missing says so and is never a zero. */
export const valueText = (value: number | null, unit?: string) =>
  value === null
    ? 'not known'
    : `${plain(value)}${unit === '%' ? '%' : shortUnit(unit) ? ` ${unit}` : ''}`
/** A plan can name a metric as an identifier, such as errors-per-day. */
export function metricName({ metric, unit }: Metric): string {
  const words = /\s/.test(metric) ? metric : metric.replace(/[-_]+/g, ' ')
  const name = `${words.charAt(0).toUpperCase()}${words.slice(1)}`
  const said = !unit || shortUnit(unit) || unit.toLowerCase() === words.toLowerCase()
  return said ? name : `${name} (${unit})`
}

export const VERDICTS = {
  yes: 'It helped',
  no: 'It did not help',
  'not known yet': 'Not known yet',
} as const

/** The number that the change was for. The others are in its own page. */
export const mainMetric = ({ metrics }: Result) =>
  metrics.find(({ kind }) => kind === 'adoption') ?? metrics[0]

/** How many changes helped, only among the ones that have their numbers. */
export function resultsHeading(results: readonly Result[]): string {
  const known = results.filter(({ helped }) => helped !== 'not known yet')
  if (!known.length)
    return results.length ? 'No change has its numbers yet' : 'Nothing is measured here yet'
  const helped = known.filter(({ helped }) => helped === 'yes').length
  return `${helped} of ${known.length} measured ${known.length === 1 ? 'change' : 'changes'} helped`
}

/** The place of each number of a metric on a line of the given width, with the zero at its start. */
export function scale({ before, after, line }: Metric, width: number) {
  const known = [before, after, line?.value ?? null].filter((value) => value !== null)
  const low = Math.min(0, ...known)
  const high = Math.max(0, ...known) * 1.12 || 1
  return (value: number) => ((value - low) / (high - low)) * width
}

/** How many attempts fit next to each other with their names. */
const DRAWN = 5
const NOW: Record<string, string> = {
  planning: 'Planning now',
  approved: 'Ready to build',
  building: 'Building now',
}
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

/** A text that fits, with a mark when something is missing. */
export const cut = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text

interface Point {
  name: string
  /** What stands above it: its number when it counts, and why it does not when it does not. */
  label: string
  value: number
  /** Whether the goal stands on it from then on. */
  kept: boolean
  open: boolean
}

/** The numbers of a goal in order. One that nobody read stands where the last one that counts does. */
export function pointsOf({ start, unit, attempts }: Goal): Point[] {
  if (start === null) return []
  let level = start
  const points = attempts.map(({ slug, value, result, text }): Point => {
    const kept = result === 'gain' && value !== null
    const at = value ?? level
    if (kept) level = value
    const label = kept
      ? valueText(value, unit)
      : result === 'open'
        ? (NOW[text] ?? sentence(text.split(',')[0] ?? text))
        : result === 'unknown'
          ? 'Not measured'
          : sentence(text.split(':')[0] ?? text)
    const name = sentence(slug.replaceAll('-', ' '))
    return { name, label: cut(label, 20), value: at, kept, open: result === 'open' }
  })
  const first = points.length - DRAWN
  const before = first > 0 ? points[first - 1] : undefined
  const from = before
    ? {
        name: `After ${first}`,
        value:
          points
            .slice(0, first)
            .reverse()
            .find(({ kept }) => kept)?.value ?? start,
      }
    : { name: 'Start', value: start }
  return [
    { ...from, label: valueText(from.value, unit), kept: true, open: false },
    ...points.slice(-DRAWN),
  ]
}

/** The height of each number of a goal, with a little room above the highest and below the lowest. */
export function heights(points: readonly Point[], target: number | null, height: number) {
  const known = [...points.map(({ value }) => value), ...(target === null ? [] : [target])]
  const [low, high] = [Math.min(...known), Math.max(...known)]
  const room = (high - low) * 0.12 || Math.abs(high) * 0.1 || 1
  return (value: number) => ((high + room - value) / (high - low + 2 * room)) * height
}

/** What moved in the last day and what waits, in one sentence. */
export function factoryHeading(factories: readonly Factory[]): string {
  if (!factories.length) return 'No factory works here'
  const moved = new Set(
    factories.flatMap(({ project, did }) => did.map(({ slug }) => `${project} ${slug}`)),
  ).size
  const stopped = factories.reduce((sum, factory) => sum + factory.stopped.length, 0)
  const waits = stopped ? `${stopped} ${stopped === 1 ? 'waits' : 'wait'} for you` : ''
  if (!moved)
    return waits ? `Nothing moved in the last day, and ${waits}` : 'Nothing moved in the last day'
  return `${amount(moved, 'task')} moved in the last day${waits ? `, and ${waits}` : ''}`
}
