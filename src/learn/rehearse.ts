// Rehearsing the approved spec records evidence alongside the build and leaves learn for release.

import { existsSync } from 'node:fs'
import { formatCriteria } from '../build/criteria.js'
import { readConfig } from '../check/config.js'
import { previewHeader, siteOrigin } from '../check/settings/work.js'
import { hostFor } from '../hosts/index.js'
import { metricLines, metricOutput, readMetrics } from '../metrics/read.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import type { MetricReport, RehearsalGap } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'
import { REHEARSAL_GAPS } from '../status/runs.js'
import { checkoutPath } from '../workspace/paths.js'
import { previewFor } from './preview.js'
import { type PreviewProxy, probePreview, startProxy } from './preview-access.js'
import {
  alreadyCommented,
  comment,
  refusalComment,
  refusalCommented,
  replyLine,
} from './rehearsal-comment.js'
import { checkSuccess } from './success.js'

/**
 * Run the checks of the outcome against a preview, before the release. It decides nothing about the
 * change, and what stops it is recorded before it is shown.
 */
export async function rehearseSuccess(
  io: Io,
  root: string,
  store: string,
  run: RunState,
  json: boolean,
): Promise<number> {
  const config = readConfig(root)
  const site = siteOrigin(config?.site)
  const specText = readRunFile(store, run.id, 'spec.md') ?? ''
  let head: string | null = run.commit ?? null
  // A refusal is recorded before it is shown, so wl status says the checks were not rehearsed
  // even when the session never tells the person (#257). It leads with that, and its next step
  // starts with telling the person (#269). Sessions still left it out of their reply, so it is
  // also commented on the pull request, once per reason and head, and the next step quotes the
  // line to end the reply with: sessions repeat a literal line more reliably than an instruction
  // (#276).
  const refused = async <T>(reason: RehearsalGap, step: () => T | Promise<T>): Promise<T> => {
    try {
      return await step()
    } catch (error) {
      if (!(error instanceof CliError && error.code === EXIT.refused)) throw error
      const why = REHEARSAL_GAPS[reason]
      const url = run.pr?.url
      const fresh = url && !alreadyCommented(readRun(store, run.id), reason, head)
      const posted = fresh
        ? comment(root, io.env, url, refusalComment(why, specText, error.next ?? ''))
        : null
      appendEvent(store, run.id, root, {
        type: 'rehearse.refused',
        reason,
        head,
        ...(posted ? { commented: true } : {}),
      })
      throw new CliError(
        [
          `Success not rehearsed: ${why}.`,
          error.message,
          ...(posted === false
            ? [
                `The comment on the ${hostFor(root, io.env, run.pr?.url).change} could not be posted, so only your reply tells the person.`,
              ]
            : []),
        ].join('\n'),
        EXIT.refused,
        `tell the person, in your reply, by ending it with this line as written: "${replyLine(why, url)}" To rehearse them instead, ${error.next}`,
      )
    }
  }
  if (!site)
    return refused('no origin', () => {
      throw new CliError(
        'No production site origin is set.',
        EXIT.refused,
        'set it with wl config set site <url>, then rehearse again.',
      )
    })
  if (run.phase !== 'in review' || !run.pr)
    throw new CliError(
      `No open ${hostFor(root, io.env, run.pr?.url).change} is recorded for ${run.slug}.`,
      EXIT.refused,
      `open or update it with wl pr ${run.slug}, then rehearse again.`,
    )
  const cwd = run.worktree ? checkoutPath(root, run.worktree) : root
  if (!existsSync(cwd))
    throw new CliError(
      'The build worktree is missing.',
      EXIT.refused,
      'restore the build checkout before rehearsing its Success commands.',
    )
  const preview = await refused('no preview', () =>
    previewFor(io, root, run.pr?.url ?? '', run.slug, site, json),
  )
  head = preview.head
  const { origin } = preview
  const proxy = await refused('protected', () =>
    previewAccess(origin, previewHeader(config?.['preview-header']), io.env, run.slug),
  )
  let success: Awaited<ReturnType<typeof checkSuccess>>
  let metrics: MetricReport[]
  try {
    metrics = await readMetrics(
      { root, store, run },
      {
        when: 'preview',
        cwd,
        io,
        preview: { site, origin: proxy?.origin ?? origin, toolOrigin: origin },
        period: head,
      },
    )
    success = await checkSuccess(
      specText,
      {
        cwd,
        env: io.env,
        timeoutMs: 10 * 60 * 1000,
        metrics,
      },
      { site, preview: proxy?.origin ?? origin },
    )
  } finally {
    await proxy?.stop()
  }
  const commented = refusalCommented(readRun(store, run.id))
  appendEvent(store, run.id, root, { type: 'success.rehearsed', head, preview: origin, success })
  const failed = success.filter((result) => result.status === 'failed')
  const rehearsedLine = `Rehearsed Success checks on ${origin} (${head.slice(0, 7)})`
  const results = success.length
    ? formatCriteria(success).slice(1)
    : ['The spec has no Success checks.']
  // The person was told on the pull request that they were not rehearsed, so they hear the
  // result there too.
  const followUp =
    commented && run.pr
      ? comment(root, io.env, run.pr.url, [`**${rehearsedLine}.**`, '', ...results].join('\n'))
      : null
  if (json)
    printJson(io, 'wholeloop/learn@1', {
      host: hostFor(root, io.env, run.pr?.url).id,
      run: run.id,
      slug: run.slug,
      success,
      decision: null,
      note: null,
      rehearsed: true,
      preview: { head, origin },
      ...metricOutput(metrics),
      ...(followUp === null ? {} : { commented: followUp }),
    })
  else
    io.out(
      [
        `${rehearsedLine}${proxy ? `, through a loopback proxy adding ${proxy.header}` : ''}.`,
        ...results,
        ...metricLines(metrics),
        ...(followUp === false
          ? [
              `The result could not be commented on the ${hostFor(root, io.env, run.pr?.url).change}; tell the person in your reply.`,
            ]
          : []),
        ...failed.map(({ line, text }) => `Spec: ${line ?? text}`),
        ...(failed.length
          ? ['Next: show the failing spec line and ask the person to approve a corrected check.']
          : []),
      ].join('\n'),
    )
  return failed.length ? EXIT.negative : EXIT.ok
}

/**
 * A proxy to a protected preview, or null when the preview answers as it is (#245). A protected
 * one without a usable header is refused before any check runs, so no failure is recorded for a
 * sign-in page.
 */
async function previewAccess(
  origin: string,
  header: { name: string; variable: string } | null,
  env: NodeJS.ProcessEnv,
  slug: string,
): Promise<(PreviewProxy & { header: string }) | null> {
  if ((await probePreview(origin)) !== 'protected') return null
  const retry = `then run wl learn ${slug} --rehearse again.`
  if (!header)
    throw new CliError(
      `The preview at ${origin} requires authentication. Success checks did not run.`,
      EXIT.refused,
      `give rehearsals access with wl config set preview-header "<Header-Name>:<ENV_VAR>" and set that variable to the provider's bypass secret, ${retry}`,
    )
  const value = env[header.variable]
  if (!value)
    throw new CliError(
      `The preview at ${origin} requires authentication, and ${header.variable}, named by preview-header, is not set. Success checks did not run.`,
      EXIT.refused,
      `set ${header.variable} in the environment wl runs in, ${retry}`,
    )
  const access = { name: header.name, value }
  if ((await probePreview(origin, access)) === 'protected')
    throw new CliError(
      `The preview at ${origin} still requires authentication with the ${header.name} header. Success checks did not run.`,
      EXIT.refused,
      `check the value of ${header.variable} with the hosting provider, ${retry}`,
    )
  return { ...(await startProxy(origin, access)), header: header.name }
}
