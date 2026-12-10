// Rehearsing the approved spec records evidence alongside the build and leaves learn for release.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { formatCriteria } from '../build/criteria.js'
import { readConfig, siteOrigin } from '../check/config.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import type { RunState } from '../state/project.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { previewFor } from './preview.js'
import { checkSuccess } from './success.js'

export async function rehearseSuccess(
  io: Io,
  root: string,
  store: string,
  run: RunState,
  json: boolean,
): Promise<number> {
  const site = siteOrigin(readConfig(root)?.site)
  if (!site)
    throw new CliError(
      'No production site origin is set.',
      EXIT.refused,
      'set it with wl config set site <url>, then rehearse again.',
    )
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
  const { head, origin } = await previewFor(io, root, run.pr.url, run.slug, site, json)
  const success = await checkSuccess(
    readRunFile(store, run.id, 'spec.md') ?? '',
    {
      cwd,
      env: io.env,
      timeoutMs: 10 * 60 * 1000,
    },
    { site, preview: origin },
  )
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
        `Rehearsed Success checks on ${origin} (${head.slice(0, 7)}).`,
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
