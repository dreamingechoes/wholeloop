// One round of the review that holds a build back (#523): what is different since the last one, what
// each angle still has to look at, and the record that the commit reads.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { changedRulePaths } from '../rules/matching.js'
import type { AnglePlan } from '../run/clients.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git, treeOf } from '../shared/git.js'
import { readQa } from '../state/qa.js'
import { type ReviewSession, readReviews } from '../state/reviews.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import { questionHash } from './angles.js'
import {
  type GateReview,
  lastReading,
  lookOf,
  type ReviewGate,
  roundOf,
  smallIn,
  standingOf,
  stayed,
  turnOfWaiting,
  waitsFor,
} from './gate.js'
import type { Changed } from './open-angles.js'
import { sinceFile } from './pinned.js'
import { prepareReview } from './prepare.js'
import { keepReview } from './records.js'
import type { AngleReview } from './score.js'

/** Where the change of a build starts. What its base brought later is not part of it. */
export const reviewBase = (run: RunState) => run.gate?.base ?? run.setupCommits.at(-1) ?? run.base

/**
 * The files of the change that are different since a round. A file that only the base changed is not
 * one of them, so bringing it in does not ask for another review.
 */
function changedSince(
  root: string,
  before: Pick<GateReview, 'tree' | 'base'>,
  now: { tree: string; base: string },
): string[] {
  const paths = (from: string, to: string) => {
    const found = changedRulePaths(root, from, to)
    if (!found)
      throw new CliError('The change could not be read.', EXIT.refused, 'review the build again.')
    return found
  }
  const different = paths(before.tree, now.tree)
  if (!different.length) return []
  const own = new Set([...paths(before.base, before.tree), ...paths(now.base, now.tree)])
  return different.filter((path) => own.has(path))
}

// A QA waiver binds exactly one checked tree, even when a merge changes only unrelated files.
/** Whether acceptance has to run before any code reviewer may start. */
export function needsQa(run: RunState, tree: string) {
  const qa = run.gate?.qa
  return Boolean(qa && standingOf(qa, tree, qa.reviews.at(-1)?.tree === tree) !== 'passed')
}

/** What a build whose checks passed on this tree needs from its review. Null without a minimum. */
export function standingNow(root: string, run: RunState, tree: string) {
  const { gate } = run
  if (!gate) return null
  if (gate.qa && run.phase !== 'committed' && run.phase !== 'in review') {
    const standing = standingOf(gate.qa, tree, gate.qa.reviews.at(-1)?.tree === tree)
    if (standing !== 'passed') return standing
  }
  const last = gate.reviews.at(-1)
  const base = reviewBase(run)
  const same = Boolean(
    last?.passed &&
      base &&
      (last.tree === tree || (!gate.qa && !changedSince(root, last, { tree, base }).length)),
  )
  return standingOf(gate, tree, same)
}

/** Whether two looks were asked the same thing, so that the earlier answer counts for both. */
export const sameQuestion = (a: AngleReview, b: AngleReview) => {
  const asked = ({ angle, question, client, model, look, findings }: AngleReview) =>
    JSON.stringify([
      ...[angle, question, client, model, look],
      findings
        .filter(({ carried }) => carried)
        .map(({ file, line, note, carried }) => [file, line, note, carried]),
    ])
  return asked(a) === asked(b)
}

/** The next round of a build, or the one that a command left without an end. */
export async function openRound(
  { root, store, run, gate }: { root: string; store: string; run: RunState; gate: ReviewGate },
  plan: AnglePlan,
  { text, paths, ...change }: Changed,
  edited: readonly string[],
): Promise<ReviewSession> {
  const tree = treeOf(root, change.head)
  const round = gate.used + 1
  const proof = gate.qa?.reviews.at(-1)
  const priorReport =
    proof && readQa(store, root).find((entry) => entry.id === proof.review)?.report
  const notices =
    priorReport?.criteria
      .filter((entry) => entry.status === 'cannot tell')
      .map((entry) => `Unproven criterion: ${entry.criterion}`) ?? []
  const earlierText = notices.length
    ? [text, '', '## Acceptance notices', ...notices].join('\n')
    : text
  const before = gate.reviews.at(-1)
  const changed = before ? changedSince(root, before, { tree, base: change.base }) : paths
  const refuter = { client: plan.refuter.client, model: plan.refuter.model }
  const known = readReviews(store, root)
    .filter(
      (record) =>
        record.run === run.id &&
        record.round === round &&
        record.head === change.head &&
        record.base === change.base &&
        !gate.reviews.some(({ review }) => review === record.id),
    )
    .at(-1)
  const now = { tree, base: change.base }
  // An angle that waited has more than one correction to look at.
  const readings = new Map(
    plan.angles.map(({ angle: { name } }) => {
      const own = lastReading(gate.reviews, name) ?? before
      return [
        name,
        own && { own, changed: own === before ? changed : changedSince(root, own, now) },
      ]
    }),
  )
  const asked = plan.angles.map(({ angle, choice }): AngleReview => {
    const reading = readings.get(angle.name)
    const looked = lookOf(angle, before, reading?.changed ?? changed)
    const { look, findings } = looked
    const score = before?.scores.find((score) => score.angle === angle.name)
    const kept = look === 'kept' && score
    const small = look ? smallIn(before, angle.name) : []
    const fresh: AngleReview = {
      ...{ angle: angle.name, question: questionHash(angle) },
      ...{ client: (kept || choice).client, model: (kept || choice).model },
      ...{ refuter, findings, turns: [], score: null },
      ...(look ? { look } : {}),
      ...(look === 'changes' && reading ? { since: reading.own.tree } : {}),
      ...waitsFor(gate, angle.name, looked, score),
      ...(small.length ? { small } : {}),
      // Its reader has nothing new to read, so at most the second reviewer works.
      ...(look === 'answers' || look === 'kept' ? { read: true as const } : {}),
    }
    return known?.angles?.find((item) => sameQuestion(item, fresh)) ?? fresh
  })
  // What nobody corrected already keeps this round from passing.
  const angles = turnOfWaiting(gate, asked) === 'stay' ? asked.map(stayed) : asked
  const record: ReviewSession = {
    ...prepareReview(root, { ...change, paths, answers: [], description: earlierText }, known?.id),
    ...(known ? { started: known.started, seconds: known.seconds ?? 0 } : {}),
    ...{ run: run.id, round, angles },
    ...(plan.skipped.length ? { skipped: plan.skipped } : {}),
    ...(edited.length ? { editsAngles: [...edited] } : {}),
  }
  for (const own of angles) {
    const reading = readings.get(own.angle)
    if (!reading || own.look !== 'changes') continue
    const paths = ['--', ...reading.changed]
    const range = ['diff', '--no-renames', '--no-ext-diff', reading.own.tree, tree]
    writeFileSync(join(record.folder, sinceFile(own)), `${git(root, [...range, ...paths])}\n`)
  }
  await keepReview(store, root, record)
  return record
}

/** Records a complete round in its run, which is what the commit and the reports read. */
export function recordRound(
  { root, store, run, gate }: { root: string; store: string; run: RunState; gate: ReviewGate },
  record: ReviewSession,
) {
  const result = roundOf(gate, record.angles ?? [], {
    ...{ review: record.id, tree: treeOf(root, record.head), base: record.base },
  })
  appendEvent(store, run.id, root, { type: 'build.reviewed', result })
  return result
}
