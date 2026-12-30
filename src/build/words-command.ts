// The short things that a build says about itself: a note, a failure it cannot reproduce, and the answer to a
// finding.
import { HEADLESS } from '../policy/policy.js'
import { heldGate } from '../review/held.js'
import { openFollowUp } from '../run/review.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { unreproducedText } from '../signals/proof.js'
import { pendingGate } from '../state/areas/rounds.js'
import { appendEvent } from '../state/store.js'
import { loadRun } from './context.js'
import { ANSWERS, NOTE_USAGE, UNREPRODUCED_USAGE } from './usage.js'

/** A note is one line a lesson can quote, not a report. */
const NOTE_LIMIT = 300

/**
 * Records why the build had to fix its own check (#116). wl cannot tell a failure caused by the
 * change from one caused by the command checking it; the agent can, at the moment it fixes the
 * command, and the next build in the repository can only avoid the cause if it was written down.
 */
export async function note(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, NOTE_USAGE, true)
  const text = positionals[1]?.trim() ?? ''
  if (!text || positionals.length > 2)
    throw usageError('Give the cause as one quoted line after the slug.', NOTE_USAGE)
  if (text.includes('\n') || text.length > NOTE_LIMIT)
    throw usageError(`A note is one line of at most ${NOTE_LIMIT} characters.`, NOTE_USAGE)
  const { root, store, run } = loadRun(io, positionals[0], NOTE_USAGE)
  if (run.phase !== 'building' && run.phase !== 'blocked')
    throw new CliError(
      `${run.slug} is ${run.phase}: a note is recorded while building, before its commit.`,
      EXIT.refused,
      run.branch
        ? 'record a note during a build, before wl build commit.'
        : `wl build start ${run.slug}`,
    )
  appendEvent(store, run.id, root, { type: 'build.noted', note: text })
  if (values.json)
    printJson(io, 'wholeloop/build-note@1', { run: run.id, slug: run.slug, note: text })
  else io.out(`Noted for ${run.slug}: ${text}`)
  return EXIT.ok
}

/** The way out of a correction that would be a guess: what was tried, and what somebody has to find. */
export async function unreproduced(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { json: { type: 'boolean' }, tried: { type: 'string' }, missing: { type: 'string' } },
    UNREPRODUCED_USAGE,
    true,
  )
  const line = (name: 'tried' | 'missing') => {
    const text = values[name]?.trim().replace(/\s+/g, ' ') ?? ''
    if (!text || text.length > NOTE_LIMIT)
      throw usageError(
        `Give --${name} one line of at most ${NOTE_LIMIT} characters.`,
        UNREPRODUCED_USAGE,
      )
    return /[.!?]$/.test(text) ? text : `${text}.`
  }
  if (positionals.length > 1) throw usageError('Name one slug.', UNREPRODUCED_USAGE)
  const found = { tried: line('tried'), missing: line('missing') }
  const { root, store, run } = loadRun(io, positionals[0], UNREPRODUCED_USAGE)
  if (!run.signal || run.commit || (run.phase !== 'building' && run.phase !== 'blocked'))
    throw new CliError(
      'Only the first build of a signal can end because its failure could not be reproduced.',
      EXIT.refused,
      `see where the work is with wl status ${run.slug}.`,
    )
  appendEvent(store, run.id, root, { type: 'build.unreproduced', found })
  if (values.json)
    printJson(io, 'wholeloop/build-unreproduced@1', { run: run.id, slug: run.slug, ...found })
  else io.out(`${unreproducedText(run, found)} End the turn here.`)
  return EXIT.ok
}

/**
 * Records why the build leaves the code as it is for a finding of the model's review (#437). The
 * next review and the person read the reason, so a finding is never dropped in silence.
 */
export async function answer(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { json: { type: 'boolean' }, spec: { type: 'string' } },
    ANSWERS,
    true,
  )
  const number = Number(positionals[1])
  const spec = values.spec !== undefined
  const reason = (values.spec ?? positionals[2])?.trim() ?? ''
  if (!reason || positionals.length > (spec ? 2 : 3))
    throw usageError('Give the number of the finding and one quoted reason.', ANSWERS)
  if (reason.includes('\n') || reason.length > NOTE_LIMIT)
    throw usageError(`A reason is one line of at most ${NOTE_LIMIT} characters.`, ANSWERS)
  const { root, store, run } = loadRun(io, positionals[0], ANSWERS)
  const gate = heldGate(run) && pendingGate(run)
  const review = gate?.used ? gate.reviews.at(-1) : openFollowUp(run)
  if (!review)
    throw new CliError(
      `The build of ${run.slug} has no review findings to answer.`,
      EXIT.negative,
      `see the build with wl build finish ${run.slug}.`,
    )
  if (!review.findings[number - 1])
    throw usageError(`Name a finding from 1 to ${review.findings.length}.`, ANSWERS)
  // A review that only advises holds nothing back, so its reports show the reason and the build goes on.
  const wants = spec && Boolean(gate?.used)
  const next = !wants
    ? undefined
    : io.env[HEADLESS]
      ? 'end the turn. wl takes it to the plan or to the person.'
      : `show the person this finding and your reason. They can change the spec, and then you run wl plan check ${run.slug} and wl plan approve ${run.slug}. Or they say what to do under this one.`
  appendEvent(store, run.id, root, {
    type: 'build.answered',
    finding: number,
    reason,
    ...(wants ? { spec: true } : {}),
  })
  if (values.json)
    printJson(io, 'wholeloop/build-answer@1', {
      run: run.id,
      slug: run.slug,
      finding: number,
      reason,
      ...(wants ? { spec: true } : {}),
      ...(next ? { next } : {}),
    })
  else
    io.out(
      wants
        ? `Finding ${number} of ${review.findings.length} for ${run.slug} needs another spec.\nNext: ${next}`
        : `Answered finding ${number} of ${review.findings.length} for ${run.slug}.`,
    )
  return EXIT.ok
}
