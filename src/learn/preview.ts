// A pull request preview is tied to its remote head and a successful deployment status.
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { lastRead, pollDeployment, readDeployment } from '../release/deployment.js'
import { gh, pullRequestRepo } from '../shared/gh.js'
import { webUrl } from '../shared/web-url.js'

interface Deployment {
  id: number
  created_at?: string
  environment?: string
  production_environment?: boolean
}

interface Status {
  id: number
  created_at?: string
  state: string
  environment?: string
  environment_url?: string
}

type Preview =
  | { state: 'ready'; origin: string }
  | { state: 'pending'; checks?: string[] }
  | { state: 'absent' | 'unknown' }
const pending = new Set(['queued', 'pending', 'in_progress'])
const newestFirst = (a: { id: number; created_at?: string }, b: typeof a) =>
  Date.parse(b.created_at ?? '') - Date.parse(a.created_at ?? '') || b.id - a.id
const production = (name?: string) => name?.toLowerCase() === 'production'

function openHead(root: string, env: NodeJS.ProcessEnv, pr: string): string | null {
  try {
    const view = JSON.parse(gh(root, env, ['pr', 'view', pr, '--json', 'state,headRefOid'], 8000))
    return view.state === 'OPEN' && typeof view.headRefOid === 'string' && view.headRefOid
      ? view.headRefOid
      : null
  } catch {
    return null
  }
}

function readPreview(
  root: string,
  env: NodeJS.ProcessEnv,
  target: { repo: string; hostname: string },
  head: string,
  site: string,
  deadline: number,
): Preview {
  const page = <T>(endpoint: string): T[] => {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('Preview wait reached its deadline')
    return (
      JSON.parse(
        gh(
          root,
          env,
          [
            'api',
            `repos/${target.repo}/deployments${endpoint}`,
            '--hostname',
            target.hostname,
            '--paginate',
            '--slurp',
          ],
          Math.min(8000, remaining),
        ),
      ) as T[][]
    ).flat()
  }
  try {
    const deployments = page<Deployment>(`?sha=${encodeURIComponent(head)}`).sort(newestFirst)
    for (const deployment of deployments) {
      if (deployment.production_environment || production(deployment.environment)) continue
      const status = page<Status>(`/${deployment.id}/statuses`).sort(newestFirst)[0]
      if (!status || pending.has(status.state)) return { state: 'pending' }
      if (status.state !== 'success' || production(status.environment)) continue
      const origin = webUrl(status.environment_url ?? '')?.origin
      if (origin && origin !== site) return { state: 'ready', origin }
    }
    return { state: 'absent' }
  } catch {
    return { state: 'unknown' }
  }
}

export async function previewFor(
  io: Io,
  root: string,
  pr: string,
  slug: string,
  site: string,
  json: boolean,
): Promise<{ head: string; origin: string }> {
  const target = pullRequestRepo(pr)
  const head = target && openHead(root, io.env, pr)
  const retry = `run wl learn ${slug} --rehearse again.`
  if (!target || !head)
    throw new CliError(
      'Cannot read the head of an open pull request.',
      EXIT.refused,
      `check the pull request and gh access, then ${retry}`,
    )
  const read = (deadline: number): Preview => {
    const preview = readPreview(root, io.env, target, head, site, deadline)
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
      () => readPreview(root, io.env, target, head, site, Date.now() + 8000),
      (result) => result.state !== 'absent',
    )
  if (preview.state !== 'ready')
    throw new CliError(
      preview.state === 'unknown'
        ? 'Cannot read the preview deployments.'
        : `No successful preview deployment with an environment URL for ${head.slice(0, 7)}.`,
      EXIT.refused,
      `check the deployment and its environment URL in the pull request, then ${retry}`,
    )
  if (openHead(root, io.env, pr) !== head)
    throw new CliError('The pull request head changed before rehearsal.', EXIT.refused, retry)
  return { head, origin: preview.origin }
}
