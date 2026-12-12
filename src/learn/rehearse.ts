// Rehearsing the approved spec records evidence alongside the build and leaves learn for release.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { formatCriteria } from '../build/criteria.js'
import { previewHeader, readConfig, siteOrigin } from '../check/config.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import type { RehearsalGap } from '../state/events.js'
import type { RunState } from '../state/project.js'
import { REHEARSAL_GAPS } from '../state/status.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { previewFor } from './preview.js'
import { type PreviewProxy, probePreview, startProxy } from './preview-access.js'
import { checkSuccess } from './success.js'

export async function rehearseSuccess(
  io: Io,
  root: string,
  store: string,
  run: RunState,
  json: boolean,
): Promise<number> {
  const config = readConfig(root)
  const site = siteOrigin(config?.site)
  // A refusal is recorded before it is shown, so wl status says the checks were not rehearsed
  // even when the session never tells the person (#257). It leads with that, and its next step
  // starts with telling the person, because a session that read only the fix kept it to itself
  // (#269).
  const refused = async <T>(reason: RehearsalGap, step: () => T | Promise<T>): Promise<T> => {
    try {
      return await step()
    } catch (error) {
      if (!(error instanceof CliError && error.code === EXIT.refused)) throw error
      appendEvent(store, run.id, root, { type: 'rehearse.refused', reason })
      throw new CliError(
        `Success not rehearsed: ${REHEARSAL_GAPS[reason]}.\n${error.message}`,
        EXIT.refused,
        `tell the person, in your reply, that the Success checks of ${run.slug} were not rehearsed because ${REHEARSAL_GAPS[reason]}, and that they check them themselves, on the preview if there is one, before merging. To rehearse them instead, ${error.next}`,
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
      `No open pull request is recorded for ${run.slug}.`,
      EXIT.refused,
      `open or update it with wl pr ${run.slug}, then rehearse again.`,
    )
  const cwd = run.worktree ? join(root, run.worktree) : root
  if (!existsSync(cwd))
    throw new CliError(
      'The build worktree is missing.',
      EXIT.refused,
      'restore the build checkout before rehearsing its Success commands.',
    )
  const { head, origin } = await refused('no preview', () =>
    previewFor(io, root, run.pr?.url ?? '', run.slug, site, json),
  )
  const proxy = await refused('protected', () =>
    previewAccess(origin, previewHeader(config?.['preview-header']), io.env, run.slug),
  )
  let success: Awaited<ReturnType<typeof checkSuccess>>
  try {
    success = await checkSuccess(
      readRunFile(store, run.id, 'spec.md') ?? '',
      {
        cwd,
        env: io.env,
        timeoutMs: 10 * 60 * 1000,
      },
      { site, preview: proxy?.origin ?? origin },
    )
  } finally {
    await proxy?.stop()
  }
  appendEvent(store, run.id, root, { type: 'success.rehearsed', head, preview: origin, success })
  const failed = success.filter((result) => result.status === 'failed')
  if (json)
    printJson(io, 'wholeloop/learn@1', {
      run: run.id,
      slug: run.slug,
      success,
      decision: null,
      note: null,
      rehearsed: true,
      preview: { head, origin },
    })
  else
    io.out(
      [
        `Rehearsed Success checks on ${origin} (${head.slice(0, 7)})${proxy ? `, through a loopback proxy adding ${proxy.header}` : ''}.`,
        ...(success.length
          ? formatCriteria(success).slice(1)
          : ['The spec has no Success checks.']),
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
