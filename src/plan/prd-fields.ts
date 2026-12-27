// Initiatives and single changes share these sections so later steps read the same definitions.
import { metricValue } from '../metrics/value.js'
import { checkpointDays } from './checkpoint-days.js'

export const MEASUREMENT = 'Measurement plan'
export const ROLLOUT = 'Rollout'
export const LAUNCH = 'Launch'
export const SCOPES = 'Scopes'
export const MEASUREMENT_COLUMNS = [
  'Metric',
  'Kind',
  'Baseline',
  'Target',
  'Source',
  'Window',
  'Closing rule',
]
export const ROLLOUT_COLUMNS = ['Exposure', 'Entry', 'Exit', 'Rollback']
export const LAUNCH_COLUMNS = ['Audience', 'Channel']

export interface Measurement {
  metric: string
  kind: 'adoption' | 'guardrail'
  baseline: string
  target: string
  source: string
  window: string
  closingRule: string
}

export interface Rollout {
  flag: string
  steps: { exposure: number; entry: string; exit: string; rollback: string }[]
}

interface LaunchAudience {
  audience: string
  channel: string
  message?: string
}

/** Whether a section says `N/A` with its reason. Without the reason it is only an empty section. */
export const notApplicable = (text: string) => /^N\/A\s+—\s+\S.*$/i.test(text.trim())
const NAME = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*'
export const validName = new RegExp(`^${NAME}$`)
const point = (name: string) => new RegExp(`^${name}\\.${NAME}$`)
const flagLine = new RegExp(`^Flag:\\s*\`?(flag\\.${NAME})\`?$`, 'i')
/** Whether an initiative is released in parts, which most are not. */
export const hasScopes = (sections: ReadonlyMap<string, string>) => {
  const text = sections.get(SCOPES)
  return text !== undefined && !notApplicable(text)
}
const stripCode = (cell: string) => cell.replace(/^`([^`]+)`$/, '$1')

/** A Markdown table. A bar or a line break inside a cell is changed so that it stays in it. */
export function table(columns: readonly string[], rows: readonly (readonly string[])[]): string {
  return [columns, columns.map(() => '---'), ...rows]
    .map(
      (row) =>
        `| ${row.map((cell) => cell.replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' ')).join(' | ')} |`,
    )
    .join('\n')
}

const cells = (line: string | undefined) =>
  line
    ?.trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|')) ?? []

/** The cells of one row, without the code marks that a name can have. */
export const tableCells = (line: string) => cells(line).map(stripCode)

function tableRows(text: string, columns: readonly string[], section: string, problems: string[]) {
  const lines = text.split('\n')
  const header = lines.findIndex((line) => {
    const names = cells(line)
    return (
      names.length === columns.length &&
      columns.every((name, index) => name.toLowerCase() === names[index]?.toLowerCase())
    )
  })
  const separators = cells(lines[header + 1])
  if (
    header < 0 ||
    separators.length !== columns.length ||
    !separators.every((cell) => /^:?-{3,}:?$/.test(cell))
  ) {
    problems.push(`${section} needs a table with columns ${columns.join(', ')}.`)
    return []
  }
  const rows: string[] = []
  for (const line of lines.slice(header + 2)) {
    if (!line.includes('|')) break
    rows.push(line)
  }
  if (!rows.length)
    problems.push(`${section} has no rows. Use N/A — <reason> when it does not apply.`)
  return rows.flatMap((line, index) => {
    const row = cells(line)
    if (row.length === columns.length && row.every(Boolean)) return [{ row, index: index + 1 }]
    problems.push(`${section} row ${index + 1} needs a value for every column: ${line.trim()}`)
    return []
  })
}

/** A baseline's label is independent of its value, so an unavailable baseline never means zero. */
export function baselineProvenance(value: string) {
  const baseline = value.trim().replace(/\)$/, '')
  if (/^(?:.*[ (])?declared \d{4}-\d{2}-\d{2}\s+·\s+\S.*$/i.test(baseline)) return 'declared'
  if (/^(?:.*[ (])?measured \d{4}-\d{2}-\d{2}\s+·\s+\S.*$/i.test(baseline)) return 'measured'
  if (/^(?:.*[ (])?unverified\s+—\s+\S.*$/i.test(baseline)) return 'unverified'
  if (/^(?:.*[ (])?inherited\s+—\s+\S.*$/i.test(baseline)) return 'inherited'
  if (/^none by construction$/i.test(baseline)) return 'none by construction'
  if (/^not instrumented$/i.test(baseline)) return 'not instrumented'
  return null
}

/**
 * The number that a baseline is compared with, or null. A cell with several quantities has to mark
 * the one that counts with `=`, because taking the first one would change the metric.
 */
export function baselineValue(cell: string) {
  const label = baselineProvenance(cell)
  if (label !== 'measured' && label !== 'declared' && label !== 'inherited') return null
  // A label-first cell separates its provenance with colon and space. Colons
  // inside a URL belong to the provenance, including its scheme and port.
  const labelFirst = /^(?:measured|declared|inherited)\b.*:\s+(.+)$/i.exec(cell.trim())
  const raw =
    labelFirst?.[1] ?? /^(.+?)\s+\(?(?:measured\s|declared\s|inherited\s)/i.exec(cell)?.[1]
  if (!raw) return null
  const quantity = (raw.includes('=') ? raw.slice(raw.lastIndexOf('=') + 1).trim() : raw).replace(
    /(?<=\d),(?=\d{3}\b)/g,
    '',
  )
  if ((quantity.match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)/g) ?? []).length !== 1) return null
  return metricValue(quantity)
}

/** Why a baseline that says it is measured or declared has no number to compare with, or null. */
export const baselineProblem = ({ metric, baseline }: Measurement) =>
  ['measured', 'declared'].includes(baselineProvenance(baseline) ?? '') && !baselineValue(baseline)
    ? `Metric ${metric}: name one baseline number with its unit, using = before the comparison value in a compound cell.`
    : null

/** Whether a person reads this number, so nothing can be connected to it. */
export const personSource = (source: string) => /^(?:the )?person(?:\b|$)/i.test(source)

/**
 * The metrics, the days and the rollout of a plan, with every problem in how they are written. It
 * does not stop at the first one.
 */
export function readPrdFields(sections: ReadonlyMap<string, string>) {
  const problems: string[] = []
  const content = (name: string) => {
    const text = sections.get(name) ?? ''
    return notApplicable(text) ? '' : text
  }
  const measurementLines = content(MEASUREMENT).split('\n')
  const schedule = measurementLines.filter((line) => /^Checkpoints:/i.test(line.trim()))
  const checkpoints = schedule.length
    ? checkpointDays(schedule[0]?.split(':').slice(1).join(':') ?? '')
    : null
  if (schedule.length && (!checkpoints || schedule.length > 1))
    problems.push('Use one Checkpoints: line with increasing days, such as D+7, D+30, or none.')
  const measurement = measurementLines
    .filter((line) => !/^Checkpoints:/i.test(line.trim()))
    .join('\n')
    .trim()
  // With scopes each part has a rollout and a launch of its own, and the whole has none.
  const split = hasScopes(sections)
  const rollout = split ? '' : content(ROLLOUT)
  const launch = split ? '' : content(LAUNCH)
  const metrics: Measurement[] = []
  if (measurement) {
    const seen = new Set<string>()
    for (const { row, index } of tableRows(
      measurement,
      MEASUREMENT_COLUMNS,
      MEASUREMENT,
      problems,
    )) {
      const [
        rawMetric = '',
        kind = '',
        baseline = '',
        target = '',
        rawSource = '',
        window = '',
        closingRule = '',
      ] = row
      const metric = stripCode(rawMetric)
      const source = stripCode(rawSource)
      if (!validName.test(metric))
        problems.push(`Measurement row ${index} needs a metric name, such as signup-rate.`)
      if (seen.has(metric)) problems.push(`Metric ${metric} is listed twice.`)
      seen.add(metric)
      if (!baselineProvenance(baseline))
        problems.push(`Metric ${metric} needs a baseline provenance label.`)
      if (!point('metric').test(source) && !personSource(source))
        problems.push(`Metric ${metric} needs a metric.<name> or person source.`)
      if (kind === 'adoption' || kind === 'guardrail') {
        const row = { metric, kind, baseline, target, source, window, closingRule } as const
        metrics.push(row)
        const problem = baselineProblem(row)
        if (problem) problems.push(problem)
      } else problems.push(`Metric ${metric} must be adoption or guardrail.`)
    }
  }
  const flags: Rollout | null = rollout ? parseRollout(rollout, problems) : null
  const launchColumns = /\|\s*Message\s*\|?\s*$/i.test(launch.trim().split('\n')[0] ?? '')
    ? [...LAUNCH_COLUMNS, 'Message']
    : LAUNCH_COLUMNS
  const audiences: LaunchAudience[] = launch
    ? tableRows(launch, launchColumns, LAUNCH, problems).map(
        ({ row: [audience = '', channel = '', message] }) => ({
          audience,
          channel,
          ...(message ? { message } : {}),
        }),
      )
    : []
  return { metrics, checkpoints, rollout: flags, launch: audiences, problems }
}

function parseRollout(content: string, problems: string[]): Rollout | null {
  const body = content.split('\n')
  const flag = body.map((line) => flagLine.exec(line.trim())?.[1]).find(Boolean)
  if (!flag) {
    problems.push('Rollout needs Flag: flag.<name>.')
    return null
  }
  const steps: Rollout['steps'] = []
  for (const { row, index } of tableRows(body.join('\n'), ROLLOUT_COLUMNS, ROLLOUT, problems)) {
    const [percent = '', entry = '', exit = '', rollback = ''] = row
    const exposure = Number(percent.slice(0, -1))
    if (
      !/^\d+(?:\.\d+)?%$/.test(percent) ||
      exposure > 100 ||
      exposure <= (steps.at(-1)?.exposure ?? -1)
    )
      problems.push(`Rollout step ${index} needs increasing exposure between 0% and 100%.`)
    else steps.push({ exposure, entry, exit, rollback })
  }
  return { flag, steps }
}
