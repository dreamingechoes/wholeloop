// wl build start | finish | commit: the build half of the loop (#10). The agent edits files; these
// commands own the branch, the limits and the commit, and report only recorded results.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { skillInvoker } from '../agent/skill.js'
import { hostFor } from '../hosts/index.js'
import { reservedLines, reservedMoved, reservedStands } from '../plan/reserved.js'
import { HEADLESS } from '../policy/policy.js'
import { openSummary, readSummary, SUMMARY, summaryPath } from '../pr/summary.js'
import { prepareLaunch } from '../release/launch.js'
import { gateReport, nextLines } from '../review/gate-lines.js'
import { heldGate } from '../review/held.js'
import { standingNow } from '../review/round.js'
import { repositoryPreferences } from '../rules/inventory.js'
import { openFollowUp } from '../run/review.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { unreproducedText } from '../signals/proof.js'
import { checkedTree } from '../state/project.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { specPath } from '../workspace/paths.js'
import { alteredLines } from './altered.js'
import { formatAttention } from './attention.js'
import { attentionBetween, otherCommits, treeChanges } from './changes.js'
import { checksChangedLine } from './check-changes.js'
import { commit } from './commit.js'
import { loadRun } from './context.js'
import { formatCriteria } from './criteria.js'
import { exactLines } from './exact.js'
import { remove } from './remove.js'
import { leavesSettingsUncommitted, verifyUsedSettings } from './settings-choice.js'
import { ANSWER_USAGE, NOTE_USAGE, start, UNREPRODUCED_USAGE, USAGE, workFile } from './start.js'
import { treeWithoutSettings, workingTree } from './tree.js'

/** A note is one line a lesson can quote, not a report. */
const NOTE_LIMIT = 300

/** Writes the change between two trees or commits next to the spec, and returns its path. */
function writeChange(root: string, work: string, slug: string, from: string, to: string): string {
  const file = `${dirname(specPath(root, slug))}/change.diff`
  mkdirSync(dirname(file), { recursive: true })
  const diff = git(work, ['diff', '--stat', '--patch', '--no-renames', from, to])
  writeFileSync(file, diff ? `${diff}\n` : '')
  return file
}

async function finish(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
  const { root, store, run, work } = loadRun(io, positionals[0], USAGE)
  if (!run.branch || !run.base)
    throw new CliError(`No build for ${run.slug}.`, EXIT.refused, `wl build start ${run.slug}`)
  const last = run.lastCheck
  verifyUsedSettings(work, run)
  const current = workingTree(work)
  const changedSince = last ? !checkedTree(last, current) : false
  // Before the commit, the change is what wl build commit would commit, new files included,
  // whatever the branch went through. After it, the change is the build commit itself, so a
  // review that comes later, as under the spec approvals level, still sees it (#69).
  const committed = run.phase === 'committed' || run.phase === 'in review' ? run.commit : null
  const [from, to] = committed
    ? [`${committed}^`, committed]
    : ['HEAD', leavesSettingsUncommitted(run) ? treeWithoutSettings(work, current) : current]
  const changes = treeChanges(work, from, to)
  const others = otherCommits(work, run)
  const attention = attentionBetween(
    work,
    { from, to, files: changes.files },
    readRunFile(store, run.id, 'spec.md') ?? '',
  )
  // Next to the spec, so the review skill reads it without running git (#66). The work folder is never
  // committed.
  const diffFile = writeChange(root, work, run.slug, from, to)
  const reservedNow = reservedStands(store, run)
  const passed = Boolean(last?.passed) && !changedSince && reservedNow
  const launch = passed || committed ? prepareLaunch({ root, store, run }) : null
  const approvals = run.approvals ?? repositoryPreferences(root, io.env).approvals.value
  // A build with a minimum shows the person nothing to approve until its review let it through.
  const standing = passed && !committed ? standingNow(root, run, current) : null
  const held = run.gate && standing && standing !== 'passed' ? { gate: run.gate, standing } : null
  const next =
    !passed || committed || held ? null : approvals === 'spec-and-result' ? 'approve' : 'commit'
  const review = skillInvoker(io.env, root)('wl-review', run.slug)
  // A file that appeared after the last check, such as a temporary fixture left in the project's
  // own folders, is named, so the cause of "changed after the last check" is visible (#84).
  const added =
    last && changedSince
      ? treeChanges(work, last.after ?? last.tree, current)
          .files.filter((file) => file.status === 'A')
          .map((file) => file.path)
      : []
  if (values.json) {
    printJson(io, 'wholeloop/build-finish@2', {
      run: run.id,
      slug: run.slug,
      passed,
      next,
      ...(run.gate && standing
        ? {
            review: {
              ...{ standing, minimum: run.gate.minimum, rounds: run.gate.rounds },
              round: run.gate.reviews.at(-1)?.round ?? 0,
              next: nextLines(run.slug, run.gate, standing),
            },
          }
        : {}),
      changedSinceCheck: changedSince,
      addedSinceCheck: added,
      attempts: run.attempts,
      limit: run.limit,
      lastCheck: last,
      criteria: last?.criteria ?? [],
      diffStat: changes.stat,
      changeFile: diffFile,
      ...(launch ? { launchFile: launch } : {}),
      committed,
      files: changes.files,
      attention,
      otherCommits: others,
      ...(committed || passed ? { skill: review.skill, args: review.args } : {}),
    })
    return passed ? EXIT.ok : EXIT.negative
  }
  const commitCommand = `wl build commit ${run.slug} --message "<subject>"`
  const reviewLine = `For an independent review first, the person can run ${review.command} in a new session; it reads ${workFile(root, run, 'change.diff', io)}.`
  const summary = summaryPath(root, work, run.slug)
  const unwritten = next !== null && 'problems' in readSummary(summary)
  if (unwritten) openSummary(summary)
  const lines = [
    last
      ? `Last check (attempt ${last.attempt} of ${run.limit}): ${last.checks
          .map((check) => `${check.passed ? '✓' : '✗'} ${check.name}`)
          .join('  ')}`
      : `No checks recorded yet. Run wl check --for ${run.slug}.`,
    ...alteredLines(last?.altered),
    ...formatCriteria(last?.criteria ?? []),
    ...(last?.sensitivityProblem ? [last.sensitivityProblem] : []),
    ...(last?.checksChanged ? [checksChangedLine(last.checksChanged)] : []),
    ...(last ? exactLines(last) : []),
    ...(last?.reserved ? reservedLines(last.reserved) : []),
    ...(reservedNow ? [] : [reservedMoved(run.slug).message]),
    ...(changedSince
      ? [
          run.again === current
            ? `An earlier version did not check what the checks themselves changed. Run wl check --for ${run.slug} again. It uses no attempt.`
            : `Files changed after the last check. Run wl check --for ${run.slug} again.`,
          ...(added.length
            ? [
                `New since then: ${added.join(', ')}. A temporary file belongs in ${dirname(workFile(root, run, 'spec.md', io))}/, which is never committed.`,
              ]
            : []),
        ]
      : []),
    changes.stat || (committed ? 'The build commit changes nothing.' : 'No changes to commit.'),
    // What alters the checks was already said, with what it alters.
    ...formatAttention(
      attention.filter(({ path }) => !last?.altered?.some((item) => item.path === path)),
    ),
    ...(unwritten
      ? [
          `Write ${workFile(root, run, SUMMARY, io)} for the reviewer before the commit. The ${hostFor(root, io.env, run.pr?.url).change} begins with it.`,
        ]
      : []),
    ...(launch
      ? [
          `Review the launch drafts in ${launch} before opening the ${hostFor(root, io.env, run.pr?.url).change}.`,
        ]
      : []),
    ...(others.length
      ? [
          'Also on this branch, not made by wl:',
          ...others.map((other) => `  ${other.sha.slice(0, 7)} ${other.subject}`),
        ]
      : []),
    ...(run.gate && standing ? gateReport(run.slug, run.gate, standing) : []),
    ...(held
      ? nextLines(run.slug, held.gate, held.standing).map(
          (line, index) => `${index ? '     ' : 'Next:'} ${line}`,
        )
      : [
          committed
            ? `Committed as ${committed.slice(0, 7)}. The committed change is in ${workFile(root, run, 'change.diff', io)}, for ${review.command} in a new session.`
            : next === 'approve'
              ? `Ready to commit once the person approves: ${commitCommand}\n${reviewLine}`
              : next === 'commit'
                ? `${reviewLine}\nNext: commit now with ${commitCommand} --why "<paragraph>"${io.env[HEADLESS] ? '' : `, then open the ${hostFor(root, io.env, run.pr?.url).change} with wl pr ${run.slug}`}.`
                : 'Not ready to commit.',
        ]),
  ]
  io.out(lines.join('\n'))
  return passed ? EXIT.ok : EXIT.negative
}

/**
 * Records why the build had to fix its own check (#116). wl cannot tell a failure caused by the
 * change from one caused by the command checking it; the agent can, at the moment it fixes the
 * command, and the next build in the repository can only avoid the cause if it was written down.
 */
async function note(args: string[], io: Io): Promise<number> {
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
async function unreproduced(args: string[], io: Io): Promise<number> {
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
async function answer(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { json: { type: 'boolean' }, spec: { type: 'string' } },
    ANSWER_USAGE,
    true,
  )
  const number = Number(positionals[1])
  const spec = values.spec !== undefined
  const reason = (values.spec ?? positionals[2])?.trim() ?? ''
  if (!reason || positionals.length > (spec ? 2 : 3))
    throw usageError('Give the number of the finding and one quoted reason.', ANSWER_USAGE)
  if (reason.includes('\n') || reason.length > NOTE_LIMIT)
    throw usageError(`A reason is one line of at most ${NOTE_LIMIT} characters.`, ANSWER_USAGE)
  const { root, store, run } = loadRun(io, positionals[0], ANSWER_USAGE)
  const gate = heldGate(run)
  const review = gate?.used ? gate.reviews.at(-1) : openFollowUp(run)
  if (!review)
    throw new CliError(
      `The build of ${run.slug} has no review findings to answer.`,
      EXIT.negative,
      `see the build with wl build finish ${run.slug}.`,
    )
  if (!review.findings[number - 1])
    throw usageError(`Name a finding from 1 to ${review.findings.length}.`, ANSWER_USAGE)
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

export const buildCommand: Command = {
  summary: 'Start, finish or commit the build of an approved spec',
  usage: USAGE.split(' | '),
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return start(rest, io)
    if (sub === 'finish') return finish(rest, io)
    if (sub === 'commit') return commit(rest, io)
    if (sub === 'note') return note(rest, io)
    if (sub === 'answer') return answer(rest, io)
    if (sub === 'unreproduced') return unreproduced(rest, io)
    if (sub === 'remove') return remove(rest, io)
    throw usageError('Choose start, finish, commit, note, answer, unreproduced or remove.', USAGE)
  },
}
