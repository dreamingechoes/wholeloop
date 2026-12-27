// A pull request preview is tied to its remote head and a successful deployment status.

import { hostFor } from '../hosts/index.js'
import type { Preview } from '../hosts/types.js'
import { lastRead, pollDeployment, readDeployment } from '../release/deployment.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'

function openHead(root: string, env: NodeJS.ProcessEnv, pr: string): string | null {
  try {
    const view = hostFor(root, env, pr).view(pr, ['state', 'headRefOid'], 8000)
    return view.state === 'OPEN' && typeof view.headRefOid === 'string' && view.headRefOid
      ? view.headRefOid
      : null
  } catch {
    return null
  }
}

/**
 * The address where this exact commit is deployed. It waits up to ten minutes for a deployment that
 * runs, and refuses when the host cannot tie an address to the head, because another commit would
 * prove nothing.
 */
export async function previewFor(
  io: Io,
  root: string,
  pr: string,
  slug: string,
  site: string,
  json: boolean,
): Promise<{ head: string; origin: string }> {
  const host = hostFor(root, io.env, pr)
  const head = openHead(root, io.env, pr)
  const retry = `run wl learn ${slug} --rehearse again.`
  if (!head)
    throw new CliError(
      `Cannot read the head of an open ${host.change}.`,
      EXIT.refused,
      `check the ${host.change} and ${host.cli} access, then ${retry}`,
    )
  const read = (deadline: number): Preview => {
    const preview = host.preview(pr, head, site, deadline)
    if (preview.state !== 'absent') return preview
    // Some hosts create the deployment only when their build starts, which a pending check on
    // the head announces: until those checks finish, no deployment is not yet an answer (#245).
    const checks = readDeployment(root, io.env, head, pr, deadline)
    return checks.state === 'pending' ? { state: 'pending', checks: checks.contexts } : preview
  }
  let preview = read(Date.now() + 8000)
  if (preview.state === 'pending') {
    if (!json)
      io.out(
        preview.checks
          ? `No preview deployment of ${head.slice(0, 7)} yet, while checks still run (${preview.checks.join(', ')}). Waiting up to 10 minutes.`
          : `Preview deployment of ${head.slice(0, 7)} still running. Waiting up to 10 minutes.`,
      )
    const finished = await pollDeployment(
      read,
      (result) => result.state === 'ready' || result.state === 'absent',
    )
    if (!finished)
      throw new CliError(
        'Timed out waiting for the preview. Success checks did not run.',
        EXIT.refused,
        `once the preview is ready, ${retry}`,
      )
    if (!json) io.out(`Finished waiting for preview deployment of ${head.slice(0, 7)}.`)
    preview = finished
  }
  // The checks that announce a deployment can finish a moment before the provider records it,
  // so none found is read once more before it is the answer (#285).
  if (preview.state === 'absent')
    preview = await lastRead(
      io.env,
      () => host.preview(pr, head, site, Date.now() + 8000),
      (result) => result.state !== 'absent',
    )
  if (preview.state !== 'ready')
    throw new CliError(
      preview.state === 'unknown'
        ? 'Cannot read the preview deployments.'
        : `No successful preview deployment with an environment URL for ${head.slice(0, 7)}.`,
      EXIT.refused,
      `check the deployment and its environment URL in the ${host.change}, then ${retry}`,
    )
  if (openHead(root, io.env, pr) !== head)
    throw new CliError(`The ${host.change} head changed before rehearsal.`, EXIT.refused, retry)
  return { head, origin: preview.origin }
}
