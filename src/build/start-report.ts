// How wl build start answers, to a client as one object and to a person as lines.
import { type Check, CONFIG_PATH } from '../check/config.js'
import { GUIDE_FILE, guideStart, handGuide, type PickedGuide } from '../guides/give.js'
import { hostFor } from '../hosts/index.js'
import { noticeAccess } from '../install/access.js'
import { followLessons } from '../learn/adopted.js'
import { headlessLessons, startLines } from '../learn/lessons.js'
import { HEADLESS } from '../policy/policy.js'
import { repositoryFile } from '../rules/files.js'
import { rulesFor, rulesLines, rulesPayload } from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import { EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { signalBuildLines } from '../signals/proof.js'
import { listRuns } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { checkoutPath } from '../workspace/paths.js'
import { type checkBase, describeBaseline } from './baseline.js'
import type { RunContext } from './context.js'
import type { SettingsDecision } from './settings-choice.js'
import { sharedSettings } from './shared-settings.js'
import { workFile } from './work-file.js'
import { buildingIn, type Prepared } from './worktree.js'

/** What a new worktree was given, one line each, so a slow or missing setup is visible. */
function preparedLines({ setup, linked, skipped }: Prepared): string[] {
  return [
    setup
      ? `Setup: ${setup.command} (${setup.source === 'declared' ? 'declared' : `from ${setup.source}`}, ${setup.seconds}s)`
      : 'Setup: none; declare one with wl config set setup "<command>" if the checks need it.',
    ...(linked.length ? [`Linked: ${linked.join(', ')}`] : []),
    ...(skipped.length ? [`Not linked: ${skipped.join(', ')}`] : []),
  ]
}

/** A build that started or that goes on, with everything that its answer says. */
interface Started {
  context: RunContext
  branch: string
  limit: number
  attemptsUsed: number
  reopening: boolean
  approvals: string
  verify: string
  checks: Check[]
  configCommit: string | null
  baseCheck: Awaited<ReturnType<typeof checkBase>> | null
  worktree: string | null
  prepared: Prepared | null
  recovered?: boolean
  selected?: SettingsDecision
  guide: PickedGuide | null
}

/**
 * Print it. The model that builds reads this first, so it has everything that it cannot find by
 * itself.
 */
export function reportStart(io: Io, json: boolean, started: Started): number {
  const { context } = started
  const facts = factsOf(started, io)
  noticeAccess(io, context.root)
  if (json) printJson(io, 'wholeloop/build-start@1', payloadOf(started, facts))
  else io.out(textOf(started, facts, io))
  return EXIT.ok
}

/** What the repository says to whoever builds: its rules, its lessons and the guide of the step. */
function factsOf({ context, configCommit, worktree, guide: picked }: Started, io: Io) {
  const { root, store, run } = context
  const checkout = worktree ? checkoutPath(root, worktree) : root
  const rules = rulesFor(
    checkout,
    io.env,
    'build',
    readRunFile(store, run.id, 'spec.md') ?? run.slug,
    changedRulePaths(checkout, run.base, run.commit),
  )
  const lessons = followLessons(listRuns(store, { repo: root }))
  const files = new Set(lessons.adopted.flatMap(({ file }) => (file ? [file] : [])))
  for (const file of files) {
    if (repositoryFile(checkout, file) === null) continue
    const source = rules.find((rule) => rule.file === file)
    if (source) source.applies = [...(source.applies ?? []), 'adopted lesson']
    else rules.push({ kind: 'guidance', file, applies: ['adopted lesson'] })
  }
  const shared = configCommit
    ? sharedSettings(root, run, configCommit, listRuns(store, { repo: root }))
    : []
  const guide =
    picked &&
    guideStart(handGuide({ root, store }, run, picked), picked, workFile(root, run, GUIDE_FILE, io))
  return {
    ...{ rules, shared, guide },
    lessons: io.env[HEADLESS] ? headlessLessons(lessons.current) : lessons.current,
  }
}

type Facts = ReturnType<typeof factsOf>

function payloadOf(started: Started, { rules, shared, guide, lessons }: Facts) {
  const { context, branch, limit, attemptsUsed, reopening, approvals, verify } = started
  const { configCommit, baseCheck, worktree, prepared } = started
  const { run } = context
  return {
    run: run.id,
    slug: run.slug,
    branch,
    worktree,
    ...(guide ? { guide: guide.payload } : {}),
    limit,
    attempts: attemptsUsed,
    resumed: Boolean(run.branch),
    ...(started.recovered ? { recovered: true } : {}),
    reopened: reopening,
    configCommit,
    ...(started.selected ? { settingsDecision: started.selected } : {}),
    ...(shared.length ? { sharedSettings: shared } : {}),
    setup: prepared?.setup ?? null,
    linked: prepared?.linked ?? [],
    approvals,
    verify,
    baseline: baseCheck?.baseline ?? null,
    lessons,
    ...rulesPayload(rules),
  }
}

function textOf(started: Started, { rules, shared, guide, lessons }: Facts, io: Io): string {
  const { context, branch, limit, attemptsUsed, reopening, approvals, verify, checks } = started
  const { configCommit, baseCheck, worktree, prepared } = started
  const { root, run } = context
  return [
    ...(started.recovered ? ['Removed the worktree and branch of an interrupted start.'] : []),
    reopening
      ? `Reopened ${run.slug} on ${branch} for a follow-up to ${run.commit?.slice(0, 7)}. Make the change, then check and commit as before; wl pr ${run.slug} pushes it to the ${hostFor(root, io.env, run.pr?.url).change}.`
      : `${run.branch ? 'Resumed' : 'Started'} ${run.slug} on ${branch}.`,
    ...(worktree
      ? [
          `Building in ${buildingIn(root, worktree, io.cwd)}/: edit files there; your checkout is not touched.`,
        ]
      : []),
    ...(prepared ? preparedLines(prepared) : []),
    ...(started.selected?.choice === 'use'
      ? ['Using the chosen settings for checks, leaving them uncommitted.']
      : started.selected?.choice === 'leave'
        ? ['Building without the pending settings.']
        : []),
    ...(configCommit
      ? [
          `Committed ${CONFIG_PATH} on its own as ${configCommit.slice(0, 7)}: ${git(root, ['log', '-1', '--format=%s', configCommit])}.`,
        ]
      : []),
    ...shared.map(
      ({ branch: other }) =>
        `The same settings are committed on ${other}; both ${hostFor(root, io.env, run.pr?.url).change}s show them until one merges.`,
    ),
    `Spec: ${workFile(root, run, 'spec.md', io)}`,
    ...(guide ? [guide.line] : []),
    ...rulesLines(rules),
    `Checks: ${checks.map((check) => check.name).join(', ')}`,
    ...(baseCheck ? [describeBaseline(baseCheck.baseline, baseCheck.reused)] : []),
    `Attempts: ${attemptsUsed} of ${limit} used${reopening ? ' for this follow-up' : ''}. Check with wl check --for ${run.slug}.`,
    `Approvals: ${approvals}`,
    `Verify: ${verify}`,
    ...signalBuildLines(run),
    ...startLines(lessons),
  ].join('\n')
}
