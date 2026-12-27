// What wl pr changes on the host: a new pull request, or the open one with its follow-up, its description
// and its draft mark.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hostSilent } from '../hosts/answer.js'
import type { hostFor } from '../hosts/index.js'
import { judgePull, lookAtPull, lostAnswer, record } from '../seen/record.js'
import type { ActionSeen } from '../seen/words.js'
import { CliError, EXIT } from '../shared/errors.js'
import { defaultBranch, git } from '../shared/git.js'
import { appendEvent, writeRunFile } from '../state/store.js'
import {
  type BodyNote,
  buildBody,
  CHOSEN_TEMPLATE,
  GENERATED_BODY,
  refreshBody,
} from './description.js'
import type { Observed, Publication } from './publication.js'

type Open = ReturnType<ReturnType<typeof hostFor>['listOpen']>[number]

/** Ready is a decision of its own, taken with what the branch has now. */
function markReady(publication: Publication, open: Open, beforeChange: Observed['beforeChange']) {
  const { context, values, host, head, policy, launch, template, withDecision, assertGrant, io } =
    publication
  const { root, store, run } = context
  const of = { root, store, run: run.id }
  let seen: ActionSeen | undefined
  // --ready also applies to the build's own draft once it exists, so marking it ready never
  // needs gh directly (#54). On a pull request that is already ready it changes nothing.
  const marked = values.ready === true && open.isDraft === true
  // A follow-up of a ready pull request is a new decision, although the host has nothing to change.
  const again = policy !== undefined && open.isDraft === false && !run.ready
  if (marked || again) {
    try {
      assertGrant()
      if (marked) host.ready(open.number)
    } catch (error) {
      if (hostSilent(error)) lostAnswer(of, { action: 'ready', asked: 'ready for review' })
      const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
      throw new CliError(
        `${host.cli} could not mark ${open.url} ready for review${detail ? `: ${detail}` : '.'}`,
        EXIT.refused,
        `wl pr ${run.slug} --ready, once the cause is fixed.`,
      )
    }
    appendEvent(store, run.id, root, {
      type: 'pr.ready',
      url: open.url,
      number: open.number,
      ...(policy ? { policy } : {}),
    })
    if (policy)
      refreshBody(root, store, withDecision, head, open, io, beforeChange, launch, template)
    if (marked) seen = lookAtPull(of, host, open.url, { action: 'ready', draft: false, head })
    else record(of, judgePull(open, { action: 'ready', draft: false }))
  }
  return { marked, seen }
}

/**
 * Bring an open pull request to what the build is now. Running it again after a failure only does
 * what is missing.
 */
export function updatePull(
  publication: Publication,
  open: Open,
  observed: Observed,
  { followUp, bodyNote }: { followUp: boolean; bodyNote?: BodyNote },
) {
  const { context, values, head, launch, template, io } = publication
  const { root, store, run } = context
  const { beforeChange } = observed
  const of = { root, store, run: run.id }
  if (!run.pr) {
    appendEvent(store, run.id, root, { type: 'pr.opened', url: open.url, number: open.number })
    // Its answer was lost, and the host has just listed it.
    record(of, judgePull(open, { action: 'draft', draft: open.isDraft !== false }))
  }
  if (followUp) {
    appendEvent(store, run.id, root, {
      type: 'pr.updated',
      url: open.url,
      number: open.number,
      commit: head,
    })
  }
  // Once a build has follow-ups, the description is rebuilt so it describes the build as it
  // now stands. Running wl pr again retries it after a failure (#82).
  if (run.buildCommits.length > 1 || beforeChange || values.update) {
    open.body = refreshBody(
      root,
      store,
      run,
      head,
      open,
      io,
      beforeChange,
      launch,
      template,
      bodyNote,
    )
    if (values.update)
      appendEvent(store, run.id, root, {
        type: 'pr.body-updated',
        url: open.url,
        number: open.number,
        ...(bodyNote ?? {}),
      })
  }
  return markReady(publication, open, beforeChange)
}

/**
 * Open the pull request, after checking the grant once more. The branch is already there, so a
 * failure here is solved by running the same command.
 */
export function createPull(publication: Publication, { beforeChange }: Observed) {
  const {
    context,
    values,
    host,
    branch,
    head,
    policy,
    launch,
    template,
    ownTemplate,
    withDecision,
    assertGrant,
    io,
  } = publication
  const { root, store, run } = context
  const of = { root, store, run: run.id }
  const dir = mkdtempSync(join(tmpdir(), 'wl-pr-'))
  try {
    const bodyFile = join(dir, 'body.md')
    const body = buildBody(root, store, withDecision, head, beforeChange, launch, template, io.env)
    writeFileSync(bodyFile, body)
    let created: { url: string; number: number }
    assertGrant()
    try {
      created = host.create({
        draft: !values.ready,
        base: run.integrationBase ?? defaultBranch(root),
        branch,
        // The commit's subject, so a squash merge keeps the Conventional Commit line (#30).
        title: git(root, ['log', '-1', '--format=%s', head]),
        bodyFile,
      })
    } catch (error) {
      if (hostSilent(error))
        lostAnswer(of, {
          action: 'draft',
          asked: values.ready ? 'ready for review' : 'as a draft',
        })
      // The branch is already pushed. Running wl pr again pushes nothing new and retries only
      // the creation, so a failure here never leaves the person with work to undo.
      const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
      throw new CliError(
        `${branch} is pushed, but ${host.cli} could not open the ${host.change}${detail ? `: ${detail}` : '.'}`,
        EXIT.refused,
        `wl pr ${run.slug}, once the cause is fixed.`,
      )
    }
    writeRunFile(store, run.id, GENERATED_BODY, body)
    if (template !== null && ownTemplate) writeRunFile(store, run.id, CHOSEN_TEMPLATE, template)
    const { url, number } = created
    appendEvent(store, run.id, root, {
      type: 'pr.opened',
      url,
      number,
      ...(policy ? { policy } : {}),
    })
    const seen = lookAtPull(of, host, url, { action: 'draft', draft: !values.ready, head })
    return { url, number, seen }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
