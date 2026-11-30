// wl release <slug>: record that the build's pull request was merged, and write release notes from
// what wl recorded (#89). It reads the merge; it never merges, tags or deploys anything (#88).

import { loadRun } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { parseSpec } from '../plan/spec.js'
import { gh, requireGh } from '../shared/gh.js'
import { git } from '../shared/git.js'
import { appendEvent, readRunFile, writeRunFile } from '../state/store.js'
import { releaseNotes } from './notes.js'

const USAGE = 'wl release <slug> [--json]'

interface PullRequestView {
  state: string
  title: string
  url: string
  mergedAt: string | null
  mergeCommit: { oid: string } | null
}

export const releaseCommand: Command = {
  summary: 'Record that a build was merged, and write its release notes',
  usage: [USAGE],
  async run(args, io) {
    const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
    const { root, store, run } = loadRun(io, positionals[0], USAGE)
    if (!run.pr)
      throw new CliError(`${run.slug} has no pull request yet.`, EXIT.refused, `wl pr ${run.slug}`)
    requireGh(root, io.env)
    let view: PullRequestView
    try {
      view = JSON.parse(
        gh(root, io.env, [
          'pr',
          'view',
          String(run.pr.number),
          '--json',
          'state,title,url,mergedAt,mergeCommit',
        ]),
      ) as PullRequestView
    } catch (error) {
      const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
      throw new CliError(
        `gh could not read ${run.pr.url}${detail ? `: ${detail}` : '.'}`,
        EXIT.refused,
        `wl release ${run.slug}, once the cause is fixed.`,
      )
    }
    if (view.state !== 'MERGED' || !view.mergeCommit || !view.mergedAt)
      throw new CliError(
        view.state === 'OPEN'
          ? `${view.url} is still open.`
          : `${view.url} was closed without being merged.`,
        EXIT.refused,
        view.state === 'OPEN'
          ? `ask the person to merge it, then run wl release ${run.slug}.`
          : `ask the person whether the work should be reopened or dropped.`,
      )
    const merge = { commit: view.mergeCommit.oid, at: view.mergedAt }
    // Recorded once; running it again prints the same notes.
    if (!run.merge)
      appendEvent(store, run.id, root, {
        type: 'pr.merged',
        url: view.url,
        number: run.pr.number,
        commit: merge.commit,
        mergedAt: merge.at,
      })
    const specText = readRunFile(store, run.id, 'spec.md') ?? ''
    const subject = (sha: string) => {
      try {
        return git(root, ['log', '-1', '--format=%s', sha])
      } catch {
        return '(commit not available locally)'
      }
    }
    const notes = releaseNotes({
      title: view.title,
      spec: parseSpec(specText),
      run,
      url: view.url,
      merge,
      followUps: run.buildCommits.slice(1).map((sha) => ({ sha, subject: subject(sha) })),
    })
    writeRunFile(store, run.id, 'release.md', notes)
    if (values.json)
      printJson(io, 'wholeloop/release@1', {
        run: run.id,
        slug: run.slug,
        url: view.url,
        merge,
        notes,
      })
    else
      io.out(
        `${notes.trimEnd()}\n\nNext: once the change has had time to show its effect, /wl-learn ${run.slug}`,
      )
    return EXIT.ok
  },
}
