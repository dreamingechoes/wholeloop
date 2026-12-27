// Where the board of a launch is, and whether it still shows what was approved and applied. The
// commands that decide and the ones that publish ask here, so they never disagree.
import type { boardStanding } from '../contracts/board.js'
import type { Value } from '../contracts/schema.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import type { MetricScope } from '../metrics/plan.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { type BoardContent, boardFor } from './plan.js'

export type BoardStanding = Value<typeof boardStanding>
export const BOARD_NOTES = 'Board'
const PREPARE = 'Prepare the board of the launch with '

const CHANGES: Record<keyof BoardContent, string> = {
  plan: 'the approved plan changed',
  baselines: 'a baseline was read',
  steps: 'a rollout step was applied',
}

/** The command that shows the board of a change. */
export const boardCommandFor = (slug: string) => `wl learn ${slug} --board`

function boundBoard(root: string, store: string): Binding | undefined {
  try {
    return resolveBindings(root, store).find(
      ({ point, channel }) => point === 'board.publish' && channel !== 'none',
    )
  } catch {
    return undefined // Configuration diagnostics handle unreadable bindings.
  }
}

/** Null without a board and without a place for one, so nothing about it is printed. */
export function boardStandingOf(scope: MetricScope): BoardStanding | null {
  const { root, store, run } = scope
  const found = boardFor(scope, run.partOf ? listRuns(store, { repo: root }) : [])
  if (!found) return null
  const { slug, board } = found.run
  if (!board && !boundBoard(root, store)) return null
  const { url, evidence, content, prepared } = board ?? {}
  const parts = Object.keys(CHANGES) as (keyof BoardContent)[]
  const changed = (shown: BoardContent) =>
    parts.filter((part) => shown[part] !== found.content[part])
  return {
    slug,
    url: url ?? null,
    ...(evidence ? { evidence } : {}),
    behind: content ? changed(content).map((part) => CHANGES[part]) : [],
    // An older text would take the board back, so only the current one is worth naming.
    ...(prepared && !changed(prepared.content).length ? { file: prepared.file } : {}),
    command: boardCommandFor(slug),
  }
}

/** The board as a line of the release notes, or none. */
export const boardNotes = (
  board: Pick<NonNullable<RunState['board']>, 'url' | 'evidence'> | undefined,
): string[] => (board?.url ? [`${board.url} (${board.evidence})`] : [])

/** Where the board is, and what it does not show yet. */
export function boardLines(standing: BoardStanding | null): string[] {
  if (!standing) return []
  const { url, evidence, behind, file, command } = standing
  if (!url)
    return [
      file
        ? `Board: its text is in ${file}. When it exists, record its address with ${command} --at <url>.`
        : `Board: none yet. See it with ${command}.`,
    ]
  return [
    `Board: ${url} (${evidence})`,
    ...(behind.length
      ? [
          `The board is behind: ${behind.join(', and ')}. ${file ? `Its new text is in ${file}. When the board has it, run ${command} --at ${url}.` : `Update it with ${command}.`}`,
        ]
      : []),
  ]
}

/** One line for the reviewer. Without a binding it still says that the board can be prepared. */
export function boardCheck(scope: MetricScope): string | null {
  const { root, store, run } = scope
  const found = boardFor(scope, run.partOf ? listRuns(store, { repo: root }) : [])
  if (!found) return null
  const { slug, board } = found.run
  return board?.url
    ? `Look at the board of the launch: ${board.url}`
    : `${PREPARE}\`${boardCommandFor(slug)}\`.`
}

/** A small change needs no board, so leaving this one unticked is not worth a warning. */
export const isBoardOffer = (text: string) => text.startsWith(PREPARE)

/** Release notes of a launch that has its board, so they give its address and ask for nothing. */
export function withoutBoardOffer(notes: string): string {
  const offer = (line: string) => isBoardOffer(line.replace(/^- \[[ xX]\] /, ''))
  const lines = notes.split('\n')
  if (!lines.some(offer)) return notes
  return lines
    .filter((line) => !offer(line))
    .join('\n')
    .replace(/^## Before release\n\n+(?=## )/m, '')
}
