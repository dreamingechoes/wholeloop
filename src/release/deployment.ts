// The merge's commit is the deployment reference. A preview from the pull request can finish
// before the merged code reaches production (#216).
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { gh, pullRequestRepo } from '../shared/gh.js'

type State = 'pending' | 'failed' | 'completed' | 'absent' | 'unknown'
export interface Deployment {
  commit: string
  state: State
  contexts: string[]
}

interface StatusPage {
  statuses: { state: string; context: string }[]
}
interface CheckPage {
  check_runs: { status: string; conclusion: string | null; name: string }[]
}
const CHECK_OK = new Set(['success', 'neutral', 'skipped'])

export function readDeployment(
  root: string,
  env: NodeJS.ProcessEnv,
  commit: string,
  pr: string | undefined,
  deadline = Infinity,
): Deployment {
  const result = (state: State, contexts: string[] = []) => ({
    commit,
    state,
    contexts: [...new Set(contexts)],
  })
  if (!pr) return result('absent')
  try {
    const target = pullRequestRepo(pr)
    if (!target) return result('unknown')
    const { repo, hostname } = target
    const endpoint = `repos/${repo}/commits/${encodeURIComponent(commit)}`
    const page = <T>(path: string): T[] => {
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error('Deployment wait reached its deadline')
      return JSON.parse(
        gh(
          root,
          env,
          ['api', `${endpoint}/${path}`, '--hostname', hostname, '--paginate', '--slurp'],
          Math.min(8000, remaining),
        ),
      ) as T[]
    }
    const statuses = page<StatusPage>('status').flatMap((response) => response.statuses)
    const checks = page<CheckPage>('check-runs').flatMap((response) => response.check_runs)
    const pending = [
      ...statuses.filter(({ state }) => state === 'pending').map(({ context }) => context),
      ...checks.filter(({ status }) => status !== 'completed').map(({ name }) => name),
    ]
    if (pending.length) return result('pending', pending)
    const failed = [
      ...statuses
        .filter(({ state }) => state === 'failure' || state === 'error')
        .map(({ context }) => context),
      ...checks.filter(({ conclusion }) => !CHECK_OK.has(conclusion ?? '')).map(({ name }) => name),
    ]
    if (failed.length) return result('failed', failed)
    return result(statuses.length || checks.length ? 'completed' : 'absent')
  } catch {
    return result('unknown')
  }
}

export async function pollDeployment<T>(
  read: (deadline: number) => T,
  finished: (result: T) => boolean,
): Promise<T | null> {
  const deadline = Date.now() + 10 * 60 * 1000
  for (let remaining = deadline - Date.now(); remaining > 0; remaining = deadline - Date.now()) {
    await new Promise<void>((done) => setTimeout(done, Math.min(15_000, remaining)))
    if (Date.now() >= deadline) break
    const result = read(deadline)
    if (finished(result)) return result
  }
  return null
}

/**
 * How long a deployment record may still be on its way after the checks that announce it have
 * finished: a hosting provider records it a moment later, and reading once too soon reported no
 * preview one second before it appeared (#285). WHOLELOOP_LAST_READ_MS shortens it for tests.
 */
function lastReadMs(env: NodeJS.ProcessEnv): number {
  const value = env.WHOLELOOP_LAST_READ_MS ? Number(env.WHOLELOOP_LAST_READ_MS) : Number.NaN
  return Number.isFinite(value) && value >= 0 ? value : 20_000
}

/** Reads again within the grace while nothing is found, and returns the last read. */
export async function lastRead<T>(
  env: NodeJS.ProcessEnv,
  read: () => T,
  found: (result: T) => boolean,
): Promise<T> {
  const grace = lastReadMs(env)
  let result = read()
  // A quarter of the grace first, then the rest: most records arrive within seconds.
  for (const wait of [grace / 4, (grace * 3) / 4]) {
    if (found(result) || wait <= 0) break
    await new Promise<void>((done) => setTimeout(done, wait))
    result = read()
  }
  return result
}

/** A merge this recent may not have its production deployment recorded yet. */
const JUST_MERGED_MS = 10 * 60 * 1000

export function deploymentLine({ commit, state, contexts }: Deployment): string {
  const lead = `Deployment of ${commit.slice(0, 7)}`
  switch (state) {
    case 'pending':
      return `${lead} still running (${contexts.join(', ')})`
    case 'failed':
      return `${lead} failed (${contexts.join(', ')}).`
    case 'completed':
      return `${lead} completed.`
    case 'unknown':
      return `${lead} could not be read.`
    case 'absent':
      return `No deployment statuses or check runs for ${commit.slice(0, 7)}.`
  }
}

export async function awaitDeployment(
  io: Io,
  root: string,
  commit: string,
  pr: string | undefined,
  slug: string,
  json: boolean,
  mergedAt?: string,
): Promise<Deployment> {
  const read = () => readDeployment(root, io.env, commit, pr)
  // Only just after a merge: a repository that never deploys would otherwise wait at every learn.
  const justMerged = mergedAt !== undefined && Date.now() - Date.parse(mergedAt) < JUST_MERGED_MS
  const deployment = justMerged
    ? await lastRead(io.env, read, (result) => result.state !== 'absent')
    : read()
  if (deployment.state !== 'pending') return deployment
  if (!json) io.out(`${deploymentLine(deployment)}. Waiting up to 10 minutes.`)
  const finished = await pollDeployment(
    (deadline) => readDeployment(root, io.env, commit, pr, deadline),
    (result) => result.state === 'completed' || result.state === 'failed',
  )
  if (finished) {
    if (!json) io.out(`Finished waiting for deployment of ${commit.slice(0, 7)}.`)
    return finished
  }
  throw new CliError(
    `Timed out waiting for deployment of ${commit.slice(0, 7)}. Success checks did not run.`,
    EXIT.refused,
    `run wl learn ${slug} again when deployment finishes, or use --no-wait to check now.`,
  )
}
