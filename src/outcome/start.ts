// wl learn start and wl rollout start: the door for a change that is already in production (#591).
// Both open the same work, so whoever begins with one goes on with the other without a new start.
import { existsSync } from 'node:fs'
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import { hostFor } from '../hosts/index.js'
import { noticeAccess } from '../install/access.js'
import { slugProblem } from '../plan/naming.js'
import { openWorkFolder, shownPath, workFolder } from '../plan/workspace.js'
import { remoteUrl } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { findRun, listRuns } from '../state/runs.js'
import { appendEvent, newRunId, registerRepo } from '../state/store.js'
import { type MergedChange, mergedChange } from './change.js'
import { draftOutcome, NOT_BUILT, outcomePath } from './document.js'

export const startUsage = (command: 'learn' | 'rollout') =>
  `wl ${command} start <slug> --change <pull request|commit> | --since <date> "<what it was for>" [--json]`

/** The work that already follows a change, whoever built it. */
export const followed = (runs: readonly RunState[], change: MergedChange) =>
  runs.find(
    (run) =>
      run.phase !== 'dropped' &&
      (run.merge?.commit === change.commit ||
        (change.url !== undefined && run.pr?.url === change.url)),
  )

/** Opens the work of a change that wl did not build. */
export function openOutside(
  { root, store, io }: { root: string; store: string; io: Io },
  slug: string,
  given: { purpose?: string; change?: MergedChange; since?: string; rollout?: true },
): RunState {
  openWorkFolder(root, slug)
  noticeAccess(io, root)
  const id = newRunId(slug)
  registerRepo(store, root, remoteUrl(root))
  const { change, ...rest } = given
  appendEvent(store, id, root, {
    ...{ type: 'outcome.started', slug, ...rest },
    ...(change
      ? {
          change: {
            ...{ commit: change.commit, at: change.at, title: change.title },
            ...(change.url ? { url: change.url } : {}),
          },
          ...(change.number ? { number: change.number } : {}),
        }
      : {}),
  })
  const run = findRun(store, root, slug)
  if (!run) throw new Error(`The start of ${slug} was not recorded.`)
  return run
}

function sinceDay(text: string, now: number, usage: string): string {
  const at = Date.parse(`${text}T00:00:00.000Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
    !Number.isFinite(at) ||
    new Date(at).toISOString().slice(0, 10) !== text
  )
    throw usageError('Give the day as year, month and day, such as 2026-12-01.', usage)
  if (at > now) throw usageError('That day has not come yet.', usage)
  return text
}

export const changeLine = (run: RunState, change = 'pull request'): string => {
  const { outside, merge, pr } = run
  if (!merge) return `Change: none with a commit. Since ${outside?.since}, declared by the person.`
  const named = pr?.number ? `${change} ${pr.number}` : `"${outside?.change?.title}"`
  return `Change: ${named}, merged ${merge.at.slice(0, 10)} as ${merge.commit.slice(0, 7)}.`
}

export function startOutcome(command: 'learn' | 'rollout', args: string[], io: Io): number {
  const usage = startUsage(command)
  const { values, positionals } = parse(
    args,
    { change: { type: 'string' }, since: { type: 'string' }, json: { type: 'boolean' } },
    usage,
    true,
  )
  const [slug = '', ...words] = positionals
  const given = words.join(' ').replace(/\s+/g, ' ').trim()
  const badSlug = slugProblem(slug)
  if (badSlug) throw usageError(badSlug, usage)
  if (values.change !== undefined && values.since !== undefined)
    throw usageError('A change has its own date. Give --change or --since, and not both.', usage)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const runs = listRuns(store, { repo: root })
  const same = runs.find((run) => run.slug === slug && run.phase !== 'dropped')
  const target = values.change?.trim()
  if (target === '') throw usageError('Name the change after --change.', usage)
  const change = target === undefined ? undefined : mergedChange(root, io.env, target)
  const since =
    values.since === undefined
      ? undefined
      : sinceDay(values.since, io.clock?.now() ?? Date.now(), usage)
  const known = (change && followed(runs, change)) ?? (change || since ? undefined : same)
  if (known && !known.outside)
    throw new CliError(
      `${known.slug} already follows this change, which was built with wl.`,
      EXIT.refused,
      `wl ${command} ${known.slug}`,
    )
  if (!known) {
    if (same || existsSync(workFolder(root, slug)))
      throw new CliError(
        `Work named ${slug} already exists.`,
        EXIT.refused,
        'choose another name, or look at it with wl status.',
      )
    if (!change && !since)
      throw usageError(
        'Name the merged change with --change, or the day it began with --since.',
        usage,
      )
  }
  const purpose = given || known?.outside?.purpose
  if (!purpose) throw usageError('Say in quotes what the change was meant to achieve.', usage)
  const rollout = command === 'rollout' ? { rollout: true as const } : {}
  if (known && (known.outside?.purpose !== purpose || (rollout.rollout && !known.outside.rollout)))
    appendEvent(store, known.id, root, { type: 'outcome.updated', purpose, ...rollout })
  const run =
    (known && findRun(store, root, known.slug)) ??
    openOutside({ root, store, io }, slug, {
      purpose,
      ...(change ? { change } : {}),
      ...(since ? { since } : {}),
      ...rollout,
    })
  openWorkFolder(root, run.slug)
  const path = outcomePath(root, run.slug)
  draftOutcome(path, { slug: run.slug, purpose, rollout: Boolean(run.outside?.rollout) })
  const wanted = run.outside?.rollout
    ? 'its Success checks, its flag and the steps of its rollout'
    : 'its Success checks'
  const follow = skillInvoker(io.env, root)(`wl-${command}`, run.slug).command
  const next = run.outside?.hash
    ? follow
    : `write ${wanted} with the person, then run wl ${command} ${run.slug}`
  if (values.json)
    printJson(io, 'wholeloop/outcome-start@1', {
      ...{ run: run.id, slug: run.slug, outcome: path, purpose, next },
      ...(run.outside?.change ? { change: run.outside.change } : {}),
      ...(run.outside?.since ? { since: run.outside.since } : {}),
    })
  else
    io.out(
      [
        ...(known && known.slug !== slug
          ? [`This change is already followed as ${known.slug}, which goes on.`]
          : []),
        changeLine(run, hostFor(root, io.env).change),
        NOT_BUILT,
        `Outcome: ${shownPath(io.cwd, path)}`,
        `Next: ${next}`,
      ].join('\n'),
    )
  return EXIT.ok
}
