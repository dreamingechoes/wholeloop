// The same board for a terminal, and as Markdown for whoever builds it by hand.
import { amountText, isRelative } from '../metrics/value.js'
import { table } from '../plan/prd-fields.js'
import type { Board } from './plan.js'

type Metric = Board['metrics'][number]

const baselineText = ({ baseline }: Metric) =>
  baseline.value === null ? baseline.label : `${amountText(baseline)} (${baseline.label})`

/** A relative target also says its number, because that is the line that a chart needs. */
function targetText({ target }: Metric) {
  return target.value !== null && isRelative(target.text)
    ? `${target.text} (${amountText(target)})`
    : target.text
}

const byPerson = (reader: string) =>
  reader === 'a person' ? 'read by a person' : `read by a person: ${reader}`

function columns(rows: readonly (readonly string[])[]): string[] {
  const widths = (rows[0] ?? []).map((_, index) =>
    Math.max(...rows.map((row) => row[index]?.length ?? 0)),
  )
  return rows.map((row) =>
    `  ${row.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join('   ')}`.trimEnd(),
  )
}

const GROUPS = [
  ['adoption', 'Adoption'],
  ['guardrail', 'Guardrails'],
] as const

const decisionText = ({ decisions: { days, after } }: Board) =>
  days.length ? `${days.map((day) => `D+${day}`).join(', ')} after ${after}` : `One, after ${after}`

const markText = ({ exposure, decision }: Board['marks'][number]) =>
  `${exposure}%${decision === 'rollback' ? ', rolled back' : ''}`
const nextText = ({ exposure, when }: NonNullable<Board['next']>) =>
  `${exposure}%${when ? `, when ${when}` : ''}`

/** The board as a person reads it before it exists. */
export function boardPreview(board: Board): string[] {
  return [
    board.title,
    ...(board.goal ? [board.goal] : []),
    ...GROUPS.flatMap(([kind, heading]) => {
      const rows = board.metrics
        .filter((metric) => metric.kind === kind)
        .map((metric) => [
          metric.metric,
          `baseline ${baselineText(metric)}`,
          `target ${targetText(metric)}`,
          `over ${metric.window}`,
          metric.reader ? byPerson(metric.reader) : '',
        ])
      return rows.length ? ['', heading, ...columns(rows)] : []
    }),
    ...(board.flag
      ? [
          '',
          'Marks',
          ...columns([
            ...board.marks.map((mark) => [mark.on, markText(mark)]),
            ...(board.next ? [['next', nextText(board.next)]] : []),
          ]),
        ]
      : []),
    '',
    'Decisions',
    `  ${decisionText(board)}`,
  ]
}

/** The board as a document, with everything that somebody needs to build it by hand. */
export function boardMarkdown(board: Board): string {
  const place = ({ reader, reading }: Metric) =>
    reader
      ? `a number, ${byPerson(reader)}. Latest: ${reading ? `${amountText(reading)} on ${reading.on}` : 'not read yet'}`
      : 'a chart, with its baseline and its target as lines'
  return [
    `# ${board.title}`,
    ...(board.goal ? [board.goal] : []),
    ...GROUPS.flatMap(([kind, heading]) => {
      const rows = board.metrics.filter((metric) => metric.kind === kind)
      return rows.length
        ? [
            `## ${heading}`,
            table(
              ['Metric', 'Shown as', 'Baseline', 'Target', 'Window', 'Closing rule'],
              rows.map((metric) => [
                metric.metric,
                place(metric),
                `${baselineText(metric)}${metric.baseline.on ? ` on ${metric.baseline.on}` : ''}`,
                targetText(metric),
                metric.window,
                metric.closingRule,
              ]),
            ),
          ]
        : []
    }),
    ...(board.flag
      ? [
          '## Marks',
          [
            `The steps of ${board.flag}:`,
            '',
            ...board.marks.map((mark) => `- ${mark.on}: ${markText(mark)}`),
            ...(board.next ? [`- Next: ${nextText(board.next)}`] : []),
          ].join('\n'),
        ]
      : []),
    '## Decisions',
    `${decisionText(board)}.`,
    '',
  ].join('\n\n')
}
