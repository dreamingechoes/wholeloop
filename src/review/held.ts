// The review of a build with a minimum, and the person's decision to go on without reaching it (#523).
// Both end in the record of the run, where the commit looks for them.
import { loadRun, type RunContext } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { duration } from '../cost/report.js'
import { personDecides } from '../policy/decision.js'
import type { Given } from '../run/choice.js'
import { angleNeeds, anglePlan, requireAngles, requireClients } from '../run/clients.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { treeOf } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { pendingGate } from '../state/areas/rounds.js'
import type { ReviewSession } from '../state/reviews.js'
import { checkedTree, type RunState } from '../state/run-state.js'
import { appendEvent, readRun, takeRepositoryTask } from '../state/store.js'
import { choiceLines, spentLine, waitingLine } from './angle-lines.js'
import { type ReviewGate, type Standing, startersOf } from './gate.js'
import { gateReport, nextLines } from './gate-lines.js'
import { type Changed, editedAngles, type Prepared, withPaths } from './open-angles.js'
import { needsQa, openRound, recordRound, standingNow } from './round.js'
import { type AngleRun, runAngles } from './run-angles.js'
import { answered, resultOf, silentOf } from './score.js'

export const ACCEPT = 'wl review accept <slug> --note "<why>" [--json]'

/** The minimum of a build that is not committed yet. A commit was already let through. */
export const heldGate = (run: RunState | null | undefined): ReviewGate | undefined =>
  run?.phase === 'building' || run?.phase === 'blocked' ? run.gate : undefined

/** The angles that the build started with, for exactly its change. */
function heldPlan(
  { root, store }: Pick<RunContext, 'root' | 'store'>,
  gate: ReviewGate,
  env: NodeJS.ProcessEnv,
  options: Omit<NonNullable<Parameters<typeof anglePlan>[3]>, 'names'>,
) {
  return anglePlan(root, store, env, {
    ...options,
    names: gate.angles.map(({ angle }) => angle),
  })
}

type RoundRun = Pick<AngleRun, 'io' | 'plan'> &
  Partial<Pick<AngleRun, 'mayStart' | 'ended'>> & {
    /** Told once it is known who works, before the first turn. */
    starting?(record: ReviewSession, missing: string[]): void
  }

/** Runs what one round still needs. It is recorded in the run once every angle answered. */
async function reviewRound(
  { root, store, run }: RunContext,
  gate: ReviewGate,
  change: Changed,
  { starting, ...given }: RoundRun,
) {
  const edited = editedAngles(root, change)
  const opened = await openRound({ root, store, run, gate }, given.plan, change, edited)
  const missing = (opened.angles ?? []).filter((angle) => !answered(angle))
  if (missing.length)
    starting?.(
      opened,
      missing.map(({ angle }) => angle),
    )
  const record = await runAngles({ root, store, gate, ...given }, opened.id)
  const complete = (record.angles ?? []).every(answered)
  return {
    record,
    result: complete ? recordRound({ root, store, run, gate }, record) : null,
  }
}

function printHeld(
  io: Io,
  { run, root }: RunContext,
  tree: string,
  json: boolean | undefined,
  record?: ReviewSession,
) {
  const now = loadRun({ ...io, cwd: root }, run.slug, ACCEPT).run
  const gate = now.gate as ReviewGate
  const standing = standingNow(root, now, tree) as Standing
  const incomplete = record && !record.finished
  const next = nextLines(run.slug, gate, standing)
  if (json && record)
    printJson(io, 'wholeloop/review-run@2', {
      review: record,
      result: resultOf(record.angles ?? [], Boolean(gate.qa)),
      ...{ gate, standing, next: next.join('\n') },
    })
  else
    io.out(
      [
        ...(incomplete
          ? [
              ...silentOf(record.angles ?? []).map(
                ({ angle, turns }) =>
                  `No answer from ${angle}. ${turns.filter(({ problem }) => problem).at(-1)?.problem ?? ''}`,
              ),
              'The review is incomplete, so it does not count as a round.',
            ]
          : gateReport(run.slug, gate, standing)),
        ...(record
          ? [`${duration(record.seconds ?? 0)}, ${spentLine(record)}. Review ${record.id}.`]
          : []),
        ...next.map((line, index) => `${index ? '     ' : 'Next:'} ${line}`),
      ].join('\n'),
    )
  return standing === 'passed' ? EXIT.ok : EXIT.negative
}

/** wl review run for a build with a minimum: the next round, or what the last one said. */
export async function reviewHeld(
  io: Io,
  slug: string,
  prepared: Prepared,
  { given, json, records }: { given: Given; json?: boolean; records: readonly ReviewSession[] },
): Promise<number> {
  const context = loadRun(io, slug, ACCEPT)
  const { root, store } = context
  const tree = treeOf(root, prepared.head)
  if (needsQa(context.run, tree))
    throw new CliError(
      'Acceptance evidence is needed before review.',
      EXIT.refused,
      `wl qa run ${slug}`,
    )
  const last = (run: RunState) => records.find(({ id }) => id === run.gate?.reviews.at(-1)?.review)
  if (standingNow(root, context.run, tree) !== 'review')
    return printHeld(io, context, tree, json, last(context.run))
  const release = takeRepositoryTask(store, root, `review of ${prepared.target}`)
  if (!release)
    throw new CliError(
      `Another review of ${slug} is running.`,
      EXIT.refused,
      'wait for it to end, then try again.',
    )
  try {
    // Another command can have finished the round while this one waited to start.
    const now = loadRun(io, slug, ACCEPT)
    const gate = heldGate(now.run)
    if (!gate || needsQa(now.run, tree) || standingNow(root, now.run, tree) !== 'review')
      return printHeld(io, now, tree, json, last(now.run))
    const change = withPaths(root, prepared)
    const plan = heldPlan(context, gate, io.env, { given, change })
    requireAngles(plan)
    if (plan.angles.length) requireClients(angleNeeds(plan), io.env, ACCEPT, root)
    const { record } = await reviewRound(now, gate, change, {
      ...{ io, plan },
      starting(opened, missing) {
        const first = startersOf(opened.angles ?? [])
        for (const line of [
          `Reviewing ${slug}, round ${gate.used + 1} of ${gate.rounds}, minimum ${gate.minimum}: ${first.length} of ${plan.angles.length} angles, with up to ${missing.length * 2} turns, or ${missing.length * 4} if they have to be repeated.`,
          ...choiceLines(
            plan.angles
              .filter(({ angle }) => first.includes(angle.name))
              .map(({ angle, choice }) => ({ angle: angle.name, choice })),
            plan.refuter,
          ),
          ...waitingLine(first.length < missing.length ? (opened.angles ?? []) : []),
          ...plan.skipped.map(({ angle, reason }) => `  ${angle}  not needed: ${reason}`),
        ])
          io.err(line)
      },
    })
    return printHeld(io, now, tree, json, record)
  } finally {
    release()
  }
}

/** wl review accept: only the person can let a build through that did not reach its minimum. */
export function acceptReview(args: string[], io: Io): number {
  const { values, positionals } = parse(
    args,
    { note: { type: 'string' }, json: { type: 'boolean' } },
    ACCEPT,
    true,
  )
  const note = values.note?.trim()
  if (!positionals[0] || positionals.length !== 1 || !note || note.includes('\n'))
    throw usageError('Name the build and say why in one quoted line.', ACCEPT)
  const { root, store, run, work } = loadRun(io, positionals[0], ACCEPT)
  const gate = heldGate(run) && pendingGate(run)
  const last = gate?.reviews.at(-1)
  if (!gate || !last)
    throw new CliError(
      `${run.slug} has no review to accept.`,
      EXIT.refused,
      `see the build with wl build finish ${run.slug}.`,
    )
  const tree = workingTree(work)
  if (last.tree !== tree || !run.lastCheck?.passed || !checkedTree(run.lastCheck, tree))
    throw new CliError(
      `The files of ${run.slug} are not the ones that were reviewed.`,
      EXIT.refused,
      `run wl check --for ${run.slug} and wl review run ${run.slug} first.`,
    )
  if (last.passed)
    throw new CliError(
      `The review of ${run.slug} passed, so there is nothing to accept.`,
      EXIT.refused,
      `wl build finish ${run.slug}`,
    )
  const asked = readRun(store, run.id)
    .filter(({ type }) => type === 'build.reviewed')
    .at(-1)
  const heard = personDecides(root, io, Date.parse(asked?.at ?? '') || 0)
  const accepted = { review: last.review, tree, note }
  appendEvent(store, run.id, root, { type: 'review.accepted', accepted, heard })
  if (values.json)
    printJson(io, 'wholeloop/review-accept@1', { run: run.id, slug: run.slug, accepted })
  else
    io.out(
      `Accepted ${last.findings.length} open ${last.findings.length === 1 ? 'finding' : 'findings'} of ${run.slug}. The pull request will show ${last.findings.length === 1 ? 'it' : 'them'} with your reason.\nNext: wl build finish ${run.slug}`,
    )
  return EXIT.ok
}
