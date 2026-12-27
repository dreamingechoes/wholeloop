// The release notes of a change that wl did not build (#591): what the code host and Git say about
// it, and one line for what nobody recorded.

import { skillInvoker } from '../agent/skill.js'
import { hostFor } from '../hosts/index.js'
import { readMerge } from '../hosts/merge.js'
import { CHECKPOINT_NOTES, checkpointNotes } from '../learn/impact.js'
import { deploymentLine, readDeployment } from '../release/deployment.js'
import { ROLLOUT_NOTES, rolloutNotes } from '../rollout/notes.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, writeRunFile } from '../state/store.js'
import { type MergedChange, mergedChange, namesPull } from './change.js'
import { notBuilt } from './document.js'
import { followed, openOutside, recordMerge } from './start.js'

/** What went in with a merge. A squash is one commit, and a merge names the ones of its branch. */
function commitsOf(root: string, commit: string): string[] {
  try {
    const parents = git(root, ['show', '-s', '--format=%P', commit]).split(' ')
    return git(root, [
      ...['log', '--reverse', '--no-merges', '--format=- %h %s'],
      ...(parents.length > 1 ? [`${commit}^1..${commit}`] : ['-1', commit]),
    ])
      .split('\n')
      .filter(Boolean)
  } catch {
    // A shallow clone, or a merge that was not fetched.
    return []
  }
}

export function outsideNotes(run: RunState, change: MergedChange, commits: string[]): string {
  const steps = rolloutNotes(run.rollout)
  const checkpoints = checkpointNotes(run.checkpoints?.history ?? [])
  return [
    `# ${change.title}`,
    '',
    ...(run.outside?.purpose ? [run.outside.purpose, ''] : []),
    `Merged as ${change.commit.slice(0, 7)} on ${change.at.slice(0, 10)}${change.url ? `: ${change.url}` : '.'}`,
    '',
    notBuilt(run),
    '',
    ...(change.body.trim() ? ['## Description', '', change.body.trim(), ''] : []),
    ...(commits.length ? ['## Commits', '', ...commits, ''] : []),
    ...(steps.length ? [`## ${ROLLOUT_NOTES}`, '', ...steps, ''] : []),
    ...(checkpoints.length ? [`## ${CHECKPOINT_NOTES}`, '', ...checkpoints] : []),
  ].join('\n')
}

/** Whether a name that is no work here can be a change to write notes for. */
export const namesChange = (name: string | undefined) => name !== undefined && namesPull(name)

/**
 * The slug of work built with wl when the change was its own, so that its complete notes are the
 * ones written. Otherwise it writes the notes and says how it went.
 */
export function releaseOutside(
  target: string,
  io: Io,
  json: boolean,
  known?: RunState,
): { slug: string } | { code: number } {
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  if (known?.outside?.branch && !known.merge) {
    if (!known.pr)
      throw new CliError(`${known.slug} is not proposed yet.`, EXIT.refused, `wl pr ${known.slug}`)
    const { url, number } = known.pr
    const view = readMerge(
      hostFor(root, io.env, url),
      known.pr,
      `wl release ${known.slug}, once the cause is fixed.`,
    )
    if (view.state === 'CLOSED') {
      if (known.phase !== 'closed')
        appendEvent(store, known.id, root, { type: 'pr.closed', url, number })
      if (json)
        printJson(io, 'wholeloop/release@1', {
          ...{ run: known.id, slug: known.slug, url, closed: true },
        })
      else io.out(`${url} was closed without being merged. Recorded, so nothing waits for it.`)
      return { code: EXIT.negative }
    }
  }
  if (known && !known.merge && !known.pr)
    throw new CliError(
      `${known.slug} follows something without a commit, so there is nothing to write notes from.`,
      EXIT.refused,
      `wl learn ${known.slug}`,
    )
  const change = mergedChange(root, io.env, known?.pr?.url ?? known?.merge?.commit ?? target)
  const runs = listRuns(store, { repo: root })
  const found = known ?? followed(runs, change)
  if (found && !found.outside) return { slug: found.slug }
  const host = hostFor(root, io.env, change.url)
  const base = `${host.change.replaceAll(' ', '-')}-${change.number}`
  const free = (slug: string) => !runs.some((run) => run.slug === slug)
  const slug = free(base) ? base : `${base}-${change.commit.slice(0, 7)}`
  const run = found
    ? recordMerge({ root, store }, found, change)
    : openOutside({ root, store, io }, slug, { change })
  const notes = outsideNotes(run, change, commitsOf(root, change.commit))
  writeRunFile(store, run.id, 'release.md', notes)
  const deployment = readDeployment(root, io.env, change.commit, change.url)
  const invoke = skillInvoker(io.env, root)
  const next = run.outside?.purpose
    ? invoke('wl-learn', run.slug).command
    : `nothing. To measure it later, wl learn start ${run.slug} "<what it was meant to achieve>"`
  if (json)
    printJson(io, 'wholeloop/outside-release@1', {
      ...{ host: host.id, run: run.id, slug: run.slug, url: change.url ?? null },
      ...{ merge: { commit: change.commit, at: change.at }, deployment, notes, next },
    })
  else io.out([notes.trimEnd(), '', deploymentLine(deployment), `Next: ${next}`].join('\n'))
  return { code: EXIT.ok }
}
