// wl learn <slug> --board: show the board of a launch, then create or update what was shown.
import { loadRun, requireOneRelease } from '../build/context.js'
import { sha256 } from '../install/files.js'
import { readOutcome } from '../outcome/document.js'
import { requireReply, UNHEARD_LINE } from '../person/heard.js'
import { sliceRuns } from '../plan/initiative.js'
import { writeReleaseSection } from '../release/sections.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { listRuns } from '../state/runs.js'
import {
  appendEvent,
  readRun,
  readRunFile,
  takeRepositoryTask,
  writeRunFile,
} from '../state/store.js'
import { boardFor } from './plan.js'
import { BOARD_NOTES, boardCommandFor, boardNotes, withoutBoardOffer } from './standing.js'
import {
  addressIn,
  boardFile,
  boardTarget,
  knownAddress,
  placeBoard,
  type Target,
} from './target.js'
import { boardPreview } from './text.js'

export const BOARD_USAGE = 'wl learn <slug> --board [--create | --at <url>] [--json]'

interface Options {
  create?: boolean
  at?: string
  json?: boolean
}
const refuse = (message: string, next: string) => new CliError(message, EXIT.refused, next)

function goesTo({ destination: { channel, source } }: Target): string {
  if (channel === 'command') return `command ${source}`
  if (channel === 'client-tool') return `client tool ${source}`
  if (channel === 'repository-skill') return `board.md, prepared with repository skill ${source}`
  return `board.md beside the plan${source ? `, for ${source}` : ''}`
}

function boardScope(io: Io, slug: string | undefined) {
  const loaded = loadRun(io, slug, BOARD_USAGE, { allowOutside: true })
  const context = { ...loaded, run: readOutcome(loaded, io) }
  const { root, store, run } = context
  requireOneRelease(run, 'wl learn')
  if (run.phase === 'planning')
    throw refuse(
      `${run.slug} is not approved yet, and its board comes from the approved plan.`,
      `ask the person to approve the plan, then run ${boardCommandFor(run.slug)}.`,
    )
  const found = boardFor(context, run.partOf ? listRuns(store, { repo: root }) : [])
  if (!found)
    throw refuse(
      `The ${run.outside ? 'outcome' : 'approved plan'} of ${run.slug} has no Measurement plan, so there is nothing to follow on a board.`,
      'wl next shows how to go on with this work.',
    )
  if (found.run.id !== run.id)
    throw refuse(
      `The board of ${run.slug} belongs to ${found.run.slug}.`,
      `run ${boardCommandFor(found.run.slug)}.`,
    )
  return { scope: { root, store, run }, ...found }
}

/**
 * `wl learn <slug> --board`. It creates only the text that the person saw. When the plan changed
 * since then, it shows it again and creates nothing.
 */
export async function boardCommand(
  slug: string | undefined,
  { create, at, json }: Options,
  io: Io,
): Promise<number> {
  if (create && at !== undefined)
    throw usageError('Create the board or give its address, not both.', BOARD_USAGE)
  const address = at === undefined ? undefined : addressIn(at)
  if (at !== undefined && !address)
    throw usageError('Give the address of the board as a link that starts with http.', BOARD_USAGE)
  const { root, store, run } = boardScope(io, slug).scope
  const release = create ? takeRepositoryTask(store, root, `board ${run.id}`) : () => {}
  const command = boardCommandFor(run.slug)
  if (!release)
    throw refuse(
      `Another command is creating the board of ${run.slug}.`,
      `wait until it ends, then run ${command}.`,
    )
  try {
    const { scope, board, content } = boardScope(io, slug)
    const target = boardTarget(scope)
    const { channel } = target.destination
    const history = readRun(store, run.id)
    const shown = history.filter((event) => event.type === 'learn.board-shown').at(-1)
    const digest = sha256(JSON.stringify([target.terms, board]))
    const known = knownAddress(scope, target)
    const print = (
      lines: string[],
      next: string,
      result: {
        recorded?: boolean
        refused?: string
        url?: string
        evidence?: 'observed' | 'declared by the person' | 'prepared'
        file?: string
      },
    ) => {
      const { recorded = false, url, ...rest } = result
      if (json)
        printJson(io, 'wholeloop/board@1', {
          run: run.id,
          slug: run.slug,
          board,
          destination: target.destination,
          recorded,
          url: url ?? known ?? null,
          ...rest,
          next,
        })
      else io.out([...lines, `Next: ${next}`].join('\n'))
    }
    const changed = shown?.type !== 'learn.board-shown' || shown.digest !== digest
    if (!address && (!create || changed)) {
      const refused = !create
        ? undefined
        : shown
          ? 'Nothing was created: the plan, a baseline or the destination changed since the board was shown.'
          : 'Nothing was created: the person has not seen the board yet.'
      appendEvent(store, run.id, root, { type: 'learn.board-shown', digest })
      print(
        [
          ...(refused ? [refused, ''] : []),
          ...boardPreview(board),
          '',
          `Goes to: ${goesTo(target)}`,
          ...(known ? [`Updates: ${known}`] : run.board?.url ? [`Now at: ${run.board.url}`] : []),
        ],
        `show this to the person and ask whether to ${known ? 'update' : 'create'} it. When they agree, run ${command} --create.`,
        refused ? { refused } : {},
      )
      return create ? EXIT.refused : EXIT.ok
    }
    if (address && channel === 'command')
      throw refuse(
        'A command creates this board and says where it is.',
        `run ${command}, and then ${command} --create.`,
      )
    const { heard, reply } = requireReply(history, root, io)
    const record = (
      event:
        | { evidence: 'observed' | 'declared by the person'; url: string }
        | { evidence: 'prepared'; file: string },
      shows = content,
    ) => {
      appendEvent(store, run.id, root, {
        type: 'learn.board',
        destination: target.name,
        ...event,
        content: shows,
        heard,
        ...(reply ? { replyAt: reply.at } : {}),
      })
      // The notes of a change that is already released are written, so they get the address here.
      if (event.evidence === 'prepared') return
      if (readRunFile(store, run.id, 'release.md') !== null)
        writeReleaseSection(store, run.id, board.title, BOARD_NOTES, boardNotes(event))
      const runs = run.kind === 'initiative' ? listRuns(store, { repo: root }) : []
      for (const { id } of [run, ...sliceRuns(run, runs).flatMap((slice) => slice.run ?? [])]) {
        const notes = readRunFile(store, id, 'release.md')
        const left = notes && withoutBoardOffer(notes)
        if (left && left !== notes) writeRunFile(store, id, 'release.md', left)
      }
    }
    const unheard = heard === 'unknown' && !json ? [UNHEARD_LINE] : []
    if (address) {
      // What the person has in front of them is the text that wl prepared, if there is one.
      record({ evidence: 'declared by the person', url: address }, run.board?.prepared?.content)
      print([`Recorded the board at ${address} (declared by the person).`, ...unheard], 'wl next', {
        recorded: true,
        url: address,
        evidence: 'declared by the person',
      })
      return EXIT.ok
    }
    const placed = await placeBoard(scope, target, board, io.env)
    const file = boardFile(scope)
    if (placed.evidence === 'observed') {
      record({ evidence: 'observed', url: placed.url })
      print(
        [`${known ? 'Updated' : 'Created'} the board at ${placed.url} (observed).`, ...unheard],
        'wl next',
        { recorded: true, url: placed.url, evidence: 'observed' },
      )
      return EXIT.ok
    }
    record({ evidence: 'prepared', file })
    print(
      [
        `Prepared the text of the board in ${file}. ${known ? `The board at ${known} did not change.` : 'No board was created.'}`,
        ...placed.lines,
        ...unheard,
      ],
      `when the person ${known ? 'updates' : 'creates'} the board in their tool, record its address with ${command} --at ${known ?? '<url>'}.`,
      { recorded: true, evidence: 'prepared', file },
    )
    return EXIT.ok
  } finally {
    release()
  }
}
