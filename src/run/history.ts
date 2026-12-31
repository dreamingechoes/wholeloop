// A settings preview can change after the work. Only the recorded questions,
// decisions and usage can explain why a particular change went back (#748).
import type { headlessTurn, recordedPhase } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { qaRole } from '../review/qa-report.js'
import { oneLine, wrap } from '../shared/text.js'
import type { RunState } from '../state/run-state.js'
import { choiceName } from './choice.js'

type Turn = Value<typeof headlessTurn>
type Phase = Value<typeof recordedPhase>
type Reading = {
  review: string
  round: number
  passed?: boolean
  stopped?: string
  findings: readonly { file: string; line: number; angle?: string }[]
  scores?: readonly {
    angle: string
    client?: string
    model?: string | null
    score: number | null
    minimum?: number
    waits?: boolean
    kept?: boolean
  }[]
}

function decision(reading: Reading, accepted: boolean) {
  if (accepted) return 'accepted by the person'
  if (reading.passed) return 'passed'
  const first = reading.findings[0]
  const low = reading.scores?.find(
    (s) => !s.waits && s.minimum !== undefined && (s.score === null || s.score < s.minimum),
  )
  const where =
    first &&
    (first.line > 0 && !/^Part [0-9]+$/.test(first.file) && !first.file.endsWith(`:${first.line}`)
      ? `${first.file}:${first.line}`
      : first.file)
  const why = first
    ? [first.angle, where && `at ${where}`].filter(Boolean).join(' ')
    : low
      ? `${low.angle} below ${low.minimum}`
      : ''
  if (reading.stopped) return `stopped: ${reading.stopped}${why ? `, ${why}` : ''}`
  if (reading.passed === false) return `sent back${why ? ` by ${why}` : ''}`
  return first ? `finding from ${why}` : 'read'
}

function activity(turn: Pick<Turn, 'step' | 'review' | 'reserves'>, readings: Map<string, Phase>) {
  if (turn.reserves) return 'Reserved checks'
  if (turn.review)
    return (
      readings.get(turn.review)?.phase ??
      (turn.step === 'plan' ? 'Plan review' : turn.review.startsWith('qa-') ? 'QA' : 'Review')
    )
  return turn.step === 'plan' ? 'Plan' : turn.step === 'build' ? 'Build' : 'Pull request'
}

// Group parallel work by its recorded review, even when turns end in a
// different order. A turn with missing usage makes the whole sum unknown.
function account(row: Phase, turns: Turn[]) {
  const who = new Map<string, Set<string>>()
  for (const turn of turns) {
    if (row.tokens !== null)
      row.tokens = turn.tokens === null || turn.allowance ? null : row.tokens + turn.tokens
    if (!turn.client) continue
    const actual = choiceName({ client: turn.client, model: turn.model ?? null })
    const name = turn.insteadOf ? `${actual} instead of ${choiceName(turn.insteadOf)}` : actual
    const roles = who.get(name) ?? new Set<string>()
    const role =
      turn.reserves ?? (turn.angle && row.phase === 'QA' ? qaRole(turn.angle).slice(3) : turn.angle)
    if (role) roles.add(turn.refutes ? `second look at ${role}` : role)
    who.set(name, roles)
  }
  if (who.size)
    row.readers = [...who]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, roles]) => (roles.size ? `${name} (${[...roles].sort().join(', ')})` : name))
}

function workResult(turn: Turn) {
  if (turn.interrupted) return 'interrupted'
  if (turn.refused) return 'refused'
  if (turn.reserves) return 'turn ended'
  if (turn.recorded.includes('plan.approved')) return 'approved'
  if (turn.recorded.includes('build.committed')) return 'committed'
  if (turn.recorded.includes('check.recorded')) return 'checks recorded'
  return turn.recorded.at(-1)?.replaceAll('.', ' ') ?? 'turn ended'
}

/** Read one history without consulting current settings, client messages or a clock.
 * A completed manual review may have scores but no recorded controller turns. */
export function recordedHistory(run: RunState): Phase[] {
  const readings = new Map<string, Phase>()
  function remember(phase: string, read: Reading, accepted = false) {
    const readers = new Set<string>()
    for (const score of read.scores ?? [])
      if (score.client && !score.waits && !score.kept)
        readers.add(
          `${choiceName({ client: score.client, model: score.model ?? null })} (${score.angle})`,
        )
    readings.set(read.review, {
      phase,
      round: read.round,
      readers: [...readers],
      result: decision(read, accepted),
      tokens: null,
    })
  }
  for (const plan of run.planReviews?.reviews ?? [])
    remember('Plan review', plan, run.planReviews?.accepted?.review === plan.review)
  for (const qa of run.gate?.qa?.reviews ?? [])
    remember('QA', qa, run.gate?.qa?.accepted?.review === qa.review)
  for (const review of run.gate?.reviews ?? [])
    remember('Review', review, run.gate?.accepted?.review === review.review)
  for (const [index, review] of (run.modelReviews ?? []).entries())
    remember('Review', { ...review, review: review.id, round: index + 1 })
  const rows: Phase[] = []
  const grouped = new Map<Phase, Turn[]>()
  function add(row: Phase) {
    if (!grouped.has(row)) {
      rows.push(row)
      grouped.set(row, [])
    }
    return row
  }
  const numbers = new Map<string, number>()
  function open(phase: string) {
    const round = (numbers.get(phase) ?? 0) + 1
    numbers.set(phase, round)
    return add({ phase, round, readers: [], result: 'pending', tokens: null })
  }
  for (const turn of run.headless?.turns ?? []) {
    const phase = activity(turn, readings)
    const previous = rows.at(-1)
    let row: Phase
    if (turn.review) {
      const known = readings.get(turn.review)
      row = known ? add(known) : open(phase)
      if (!known) readings.set(turn.review, row)
    } else {
      row = previous?.phase === phase ? previous : open(phase)
      row.result = workResult(turn)
    }
    grouped.get(row)?.push(turn)
  }
  for (const row of readings.values()) add(row)
  for (const [row, turns] of grouped) {
    if (turns.length) row.tokens = 0
    account(row, turns)
  }
  const current = run.headless?.current
  // A parallel reader leaves the start marker until the controller stops.
  // Its gate decision is already final during the next policy check.
  const completed = current?.review && readings.get(current.review)
  if (current && !run.headless?.interrupted && (!completed || completed.result === 'pending')) {
    const phase = activity(current, readings)
    const previous = rows.at(-1)
    const row =
      (current.review && readings.get(current.review)) ||
      (!current.review && previous?.phase === phase ? previous : open(phase))
    row.current = true
    row.result = 'in progress'
  }
  return rows
}

/** Keep all readers of one round together in a terminal, including a narrow one. */
export function historyLines(rows: readonly Phase[], width = 80) {
  return rows.flatMap(({ phase, round, readers, result, tokens }) => {
    const cost = tokens === null ? 'usage unknown' : `${tokens} tokens`
    const prefix = `${phase} ${round}  `
    const room = width - prefix.length - cost.length - 2
    const title = `${prefix}${oneLine(result, Math.max(1, room))}  ${cost}`
    return [
      title,
      ...(readers.length
        ? wrap(readers.map((name) => oneLine(name, 78)).join(', '), 78)
            .split('\n')
            .map((line) => `  ${line}`)
        : []),
    ]
  })
}
