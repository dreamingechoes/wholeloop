// What the calls that a client refused mean for a turn: a look that changed nothing, a rule to say again, or
// something that needs the person.

import { realpathSync } from 'node:fs'
import { workingTree } from '../build/tree.js'
import type { ClientAdapter } from '../install/adapter.js'
import { checkedTree } from '../state/run-state.js'
import { findRun } from '../state/runs.js'
import type { readRun } from '../state/store.js'
import { type Correction, correctable, harmless, MAX_LOOKS, strayRead } from './correction.js'
import type { ProjectCommands } from './project-commands.js'
import type { TurnRequest } from './turn-request.js'

/**
 * The correction for a refused call that needs nobody, or undefined. A file tool can have the name
 * of a shell command, so a call that names what it reads is not judged here.
 */
export function tolerated(
  { command, read }: { command: string; read?: string },
  project: ProjectCommands,
  alone: boolean,
  work: string,
) {
  if (read !== undefined) return undefined
  // An absolute path inside the step's own checkout is the same file as a relative one.
  const own = placesOf(work).reduce((text, place) => text.replaceAll(`${place}/`, './'), command)
  return harmless(own, project, alone)
}

/** A client can name a path before or after resolving its links. */
const placesOf = (work: string) => [...new Set([realpathSync(work), work])]

/**
 * A text without its beginning when it is too long. A question comes last, so the end is what
 * counts.
 */
export const shortened = (text: string, limit = 1500) => {
  const trimmed = text.trim()
  return trimmed.length > limit ? `…${trimmed.slice(1 - limit)}` : trimmed
}

type Observed = ReturnType<ClientAdapter['headless']['trace']>

/** Each refused call, with what it was for. */
export function readRefusals(
  commands: Observed['commands'],
  project: ProjectCommands,
  alone: boolean,
  work: string,
) {
  const places = placesOf(work)
  const refused = commands
    .filter((entry) => entry.refused)
    .map(({ command, read }) => ({
      command,
      reads: read !== undefined,
      harmless: tolerated({ command, read }, project, alone, work),
      correction: (read === undefined
        ? correctable(command) && 'command'
        : places.every((place) => strayRead(read, place)) && 'read') as Correction | false,
    }))
  const looked = refused.filter(({ harmless }) => harmless)
  const others = refused.filter(({ harmless }) => !harmless)
  const refusedChecks = looked.filter(({ harmless }) => harmless === 'check')
  const refusedStarts = looked.filter(({ harmless }) => harmless === 'app')
  const refusedCommits = looked.filter(({ harmless }) => harmless === 'commit')
  const refusedScripts = looked.filter(({ harmless }) => harmless === 'script')
  const refusedEdits = looked.filter(({ harmless }) => harmless === 'edit')
  return {
    ...{ looked, others, refusedChecks, refusedStarts, refusedCommits, refusedScripts },
    refusedEdits,
  }
}

export type Refusals = ReturnType<typeof readRefusals>

interface Ended {
  refusals: Refusals
  /** What the turn recorded. */
  records: ReturnType<typeof readRun>
  /** The result that the step is for is recorded. */
  delivered: boolean
  /** The client ended with an error. */
  failed: boolean
  /** The build went to the model of the next level. */
  moved: boolean
  resultByPolicy: boolean
}

/**
 * What to do after the calls that the client refused: go on, say a rule once more or ask the
 * person. One serious call decides for all that came with it.
 */
export function turnVerdict(
  { step, review, correction, movesUp, context }: TurnRequest,
  ended: Ended,
) {
  const { root, store, run, work } = context
  const { refusals, records, delivered, failed, resultByPolicy } = ended
  const { looked, others, refusedChecks, refusedStarts, refusedCommits, refusedScripts } = refusals
  const { refusedEdits } = refusals
  let { moved } = ended
  // Calls sent together are refused together. One that needs a person decides for all of them.
  // A read changes nothing, so after the result it has nothing left to decide.
  const ignored = delivered ? others.filter(({ reads }) => reads) : []
  const serious = others.find((entry) => !entry.correction && !ignored.includes(entry))
  // A model can also end its turn at a refused look, with nothing recorded to go on from, or at a
  // refused check or start of the app that it never replaced with the recorded check. After the checks
  // it can want to see the app or to commit by itself and end there too, unless they were its last
  // step before the person.
  const checked = records.some(({ type }) => type === 'check.recorded')
  const waitsForResult = checked && run.approvals === 'spec-and-result' && !resultByPolicy
  // It can also end by itself after the failure, before any line says so.
  moved ||= !serious && !failed && (movesUp?.() ?? false)
  const gaveUp =
    (looked.length >= MAX_LOOKS && !moved) ||
    (!moved &&
      !correction &&
      !failed &&
      (!records.some(({ type }) => !type.startsWith('headless.')) ||
        (step === 'build' &&
          !review &&
          ((refusedChecks.length + refusedEdits.length > 0 && !checked) ||
            (refusedStarts.length + refusedCommits.length + refusedScripts.length > 0 &&
              !waitsForResult)))))
  const deciding =
    serious ??
    (delivered
      ? undefined
      : (others[0] ??
        (gaveUp
          ? (refusedCommits[0] ??
            refusedChecks[0] ??
            refusedStarts[0] ??
            refusedScripts[0] ??
            refusedEdits[0] ??
            looked[0])
          : undefined)))
  const corrects = (): Correction | undefined => {
    const building = step === 'build' && !review
    if (deciding?.harmless === 'app' && review) return 'reviewed app'
    if (deciding?.harmless === 'edit' && !review) return 'edit'
    if (deciding?.harmless === 'script') return building ? 'build script' : 'script'
    if (building && deciding?.harmless === 'commit') {
      const last = findRun(store, root, run.slug)?.lastCheck
      return last?.passed && checkedTree(last, workingTree(work)) ? 'checked commit' : 'commit'
    }
    if (building && (deciding?.harmless === 'app' || deciding?.harmless === 'check'))
      return deciding.harmless
    if (deciding) return deciding.harmless ? 'command' : deciding.correction || undefined
    // A model can print its findings, or read everything, and end without recording a review.
    return review && !delivered && !correction && !failed ? 'review' : undefined
  }
  return { denied: deciding?.command, ignored, moved, correction: corrects() }
}
