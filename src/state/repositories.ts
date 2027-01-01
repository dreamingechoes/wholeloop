// Which repository a path names, also after the person moved it (#463). A move adds a line here, so
// the event logs, which are only ever appended to, keep the path they were written with.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeWriting } from './written-by.js'

interface Move {
  from: string
  to: string
  at: string
}

const movesFile = (store: string) => join(store, 'moves.json')

/**
 * Where repositories were before, in the order of their moves. It throws when the file is broken,
 * because a guess would mix the work of two projects.
 */
export function readMoves(store: string): Move[] {
  const file = movesFile(store)
  if (!existsSync(file)) return []
  const { moves } = JSON.parse(readFileSync(file, 'utf8')) as { moves?: Move[] }
  return Array.isArray(moves) ? moves : []
}

/** Add a move to the end. The events of the runs are not touched and keep the path of their day. */
export function recordMove(store: string, move: Move): void {
  beforeWriting(store)
  const file = movesFile(store)
  mkdirSync(store, { recursive: true })
  const moves = [...readMoves(store), move]
  writeFileSync(
    `${file}.${process.pid}.tmp`,
    `${JSON.stringify({ schema: 'wholeloop/moves@1', moves }, null, 2)}\n`,
  )
  renameSync(`${file}.${process.pid}.tmp`, file)
}

/** Where the repository recorded at a path, at that time, is now. */
export const movedPath = (moves: readonly Move[], path: string, at: string): string =>
  moves.reduce((now, move) => (move.from === now && at < move.at ? move.to : now), path)

/**
 * The lasting name of the repository at a path: the path it was first used from. Another
 * repository that later takes that path gets a name of its own, so the two never share a folder.
 */
export function repositoryName(moves: readonly Move[], path: string): string {
  const names = new Map<string, string>()
  for (const { from, to, at } of moves) {
    names.set(to, names.get(from) ?? from)
    names.set(from, `${from}\0${at}`)
  }
  return names.get(path) ?? path
}

/** The name of the files of a repository, which stays the same after it is moved. */
export const repositoryKey = (store: string, root: string): string =>
  createHash('sha256')
    .update(repositoryName(readMoves(store), root))
    .digest('hex')
