// How the builds of each level went with each model (#489), from what the headless turns recorded.
// The report and the proposal of wl lessons read the same rows, so they cannot disagree.
import type { difficultyRow } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { LEVELS, type Level } from '../plan/difficulty.js'
import { buildChoice, type Choice, type Choices, choiceName } from '../run/choice.js'
import { count } from '../shared/count.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'

type DifficultyRow = Value<typeof difficultyRow>

/** Fewer builds than this say more about the tasks than about the model. */
export const ENOUGH = 5

const plural = (amount: number, one: string) => `${amount} ${one}${amount === 1 ? '' : 's'}`
const same = (a: Choice, b: Choice) => a.client === b.client && a.model === b.model

/** One row for each model that built in a run, in the order in which they worked. */
function buildsOf(run: RunState, events: readonly RunEvent[]): DifficultyRow[] {
  const level = run.difficulty?.level ?? 'normal'
  const rows: (DifficultyRow & { first?: boolean })[] = []
  let checks: boolean[] = []
  for (const event of events) {
    if (event.type === 'headless.turn-started') checks = []
    else if (event.type === 'check.recorded') checks.push(event.passed)
    else if (event.type === 'headless.moved-up') {
      const row = rows.find((one) => same(one, event.before))
      if (row) row.movedUp = 1
    } else if (event.type === 'headless.turn') {
      const { step, review, client, model = null, tokens, seconds } = event.turn
      if (step !== 'build' || review || !client) continue
      let row = rows.find((one) => same(one, { client, model }))
      if (!row) {
        row = { level, client, model, builds: 0, passedFirst: 0, movedUp: 0, tokens: 0, seconds: 0 }
        rows.push(row)
      }
      row.tokens = row.tokens === null || tokens === null ? null : row.tokens + tokens
      row.seconds += seconds
      // Only the first attempt of this model counts, also when an earlier turn made none.
      if (row.first === undefined && checks[0] !== undefined) {
        row.first = checks[0]
        row.builds = 1
        row.passedFirst = checks[0] ? 1 : 0
      }
    }
  }
  // A refusal or a question before the first attempt says nothing about the model.
  return rows.flatMap(({ first: _first, ...row }) => (row.builds ? [row] : []))
}

export interface Recorded {
  run: RunState
  events: readonly RunEvent[]
}

/** One row for each level with each model, in the order of the levels. */
export function difficultyRows(recorded: readonly Recorded[]): DifficultyRow[] {
  const rows: DifficultyRow[] = []
  for (const { run, events } of recorded)
    for (const one of buildsOf(run, events)) {
      const row = rows.find((other) => other.level === one.level && same(other, one))
      if (!row) {
        rows.push(one)
        continue
      }
      row.builds += one.builds
      row.passedFirst += one.passedFirst
      row.movedUp += one.movedUp
      row.tokens = row.tokens === null || one.tokens === null ? null : row.tokens + one.tokens
      row.seconds += one.seconds
    }
  return LEVELS.flatMap((level) =>
    rows.filter((row) => row.level === level).sort((a, b) => b.builds - a.builds),
  )
}

/** Builds that no headless turn worked on. Their session names a client, and never a model. */
export const sessionBuilds = (recorded: readonly Recorded[]) =>
  recorded.filter(
    ({ run }) =>
      run.kind === 'change' &&
      run.branch !== null &&
      !run.headless?.turns.some(({ step, review }) => step === 'build' && !review),
  ).length

const uncounted = (builds: number) =>
  builds
    ? [
        `${plural(builds, 'build')} made in a session ${builds === 1 ? 'is' : 'are'} not counted, because no model is recorded for ${builds === 1 ? 'it' : 'them'}.`,
      ]
    : []

/** The rows as a table, with the builds that a person led, which have no row. */
export function difficultyLines(
  rows: readonly DifficultyRow[],
  inSessions: number,
  time: (seconds: number) => string,
): string[] {
  if (!rows.length) return ['No headless build is recorded here yet.', ...uncounted(inSessions)]
  const cells = rows.map((row) => [
    row.level,
    choiceName(row),
    plural(row.builds, 'build'),
    `${row.passedFirst} passed at the first attempt`,
    `${row.movedUp} moved up`,
    `${row.tokens === null ? 'unknown' : count(row.tokens)} output tokens`,
    time(row.seconds),
  ])
  const widths = (cells[0] ?? []).map((_, column) =>
    Math.max(...cells.map((row) => (row[column] ?? '').length)),
  )
  const few = rows.filter(({ builds }) => builds < ENOUGH)
  return [
    'Headless builds by the difficulty of their task:',
    ...cells.map((row) =>
      row
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join('  ')
        .trimEnd(),
    ),
    ...(few.length
      ? [
          `Too little evidence, with fewer than ${ENOUGH} builds: ${few.map((row) => `${row.level} with ${choiceName(row)}`).join(', ')}.`,
        ]
      : []),
    ...uncounted(inSessions),
  ]
}

interface LevelProposal extends Choice {
  level: Level
  builds: number
  movedUp: number
  /** Absent while there are too few builds to propose anything. */
  suggestion?: string
}

/**
 * The levels whose model gives most of its builds to the next one. Only the model that the settings
 * choose now is judged, because a proposal about an earlier one would already be done.
 */
export function levelProposals(
  rows: readonly DifficultyRow[],
  steps: Pick<Choices['steps'], 'build' | 'levels'>,
): LevelProposal[] {
  return rows.flatMap(({ level, client, model, builds, movedUp }) => {
    if (!movedUp || level === 'hard' || !same(buildChoice(steps, level), { client, model }))
      return []
    const found = { level, client, model, builds, movedUp }
    if (builds < ENOUGH) return [found]
    if (movedUp * 2 <= builds) return []
    const setting = level === 'easy' ? 'build-easy-model' : 'build-model'
    return [
      {
        ...found,
        suggestion: `Choose a more capable model with wl config set ${setting} <model> --user, or let the plan call such tasks ${level === 'easy' ? 'normal' : 'hard'}.`,
      },
    ]
  })
}

/**
 * The levels whose builds had to move up, with a change of model only when there are enough of
 * them.
 */
export const proposalLines = (proposals: readonly LevelProposal[]) =>
  proposals.flatMap(({ level, builds, movedUp, suggestion, ...choice }) => [
    `- ${movedUp} of ${plural(builds, `${level} build`)} moved up from ${choiceName(choice)}${suggestion ? '' : `, too few to propose a change before ${ENOUGH}`}.`,
    ...(suggestion ? [`  Suggestion: ${suggestion}`] : []),
  ])
