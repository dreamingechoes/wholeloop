// wl build finish: what the build changed and what its checks said, before its commit or after it.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { skillInvoker } from '../agent/skill.js'
import { hostFor } from '../hosts/index.js'
import { reservedLines, reservedMoved, reservedStands } from '../plan/reserved.js'
import { HEADLESS } from '../policy/policy.js'
import { openSummary, readSummary, SUMMARY, summaryPath } from '../pr/summary.js'
import { prepareLaunch } from '../release/launch.js'
import { acceptanceLines } from '../review/acceptance.js'
import { gateReport, nextLines } from '../review/gate-lines.js'
import { needsQa, standingNow } from '../review/round.js'
import { repositoryPreferences } from '../rules/inventory.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { checkedTree } from '../state/run-state.js'
import { readRunFile } from '../state/store.js'
import { specPath } from '../workspace/paths.js'
import { alteredLines } from './altered.js'
import { formatAttention } from './attention.js'
import { attentionBetween, otherCommits, treeChanges } from './changes.js'
import { checksChangedLine } from './check-changes.js'
import { loadRun } from './context.js'
import { formatCriteria } from './criteria.js'
import { exactLines } from './exact.js'
import { leavesSettingsUncommitted, verifyUsedSettings } from './settings-choice.js'
import { treeWithoutSettings, workingTree } from './tree.js'
import { USAGE } from './usage.js'
import { workFile } from './work-file.js'

/** Writes the change between two trees or commits next to the spec, and returns its path. */
function writeChange(root: string, work: string, slug: string, from: string, to: string): string {
  const file = `${dirname(specPath(root, slug))}/change.diff`
  mkdirSync(dirname(file), { recursive: true })
  const diff = git(work, ['diff', '--stat', '--patch', '--no-renames', from, to])
  writeFileSync(file, diff ? `${diff}\n` : '')
  return file
}

/**
 * `wl build finish`: what somebody needs to see before they approve a result. It decides nothing.
 * Showing it is what a later approval refers to.
 */
export async function finish(args: string[], io: Io): Promise<number> {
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
  const qa = standing && needsQa(run, current) ? run.gate?.qa : undefined
  const linesForQa =
    standing === 'review' && qa ? [`wl qa run ${run.slug}`] : acceptanceLines(run.slug, qa)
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
              ...{ standing, minimum: (qa ?? run.gate).minimum, rounds: (qa ?? run.gate).rounds },
              round: (qa ?? run.gate).reviews.at(-1)?.round ?? 0,
              next: qa ? linesForQa : nextLines(run.slug, run.gate, standing),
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
      ...(committed || passed ? { skill: qa ? 'wl-qa' : review.skill, args: review.args } : {}),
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
    ...(qa ? linesForQa : run.gate && standing ? gateReport(run.slug, run.gate, standing) : []),
    ...(held
      ? (qa ? [] : nextLines(run.slug, held.gate, held.standing)).map(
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
