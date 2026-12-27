// What GitLab ran for a commit after its merge: its pipelines, and the preview of a merge request.
import { webUrl } from '../shared/web-url.js'
import type { GitlabApi } from './gitlab-api.js'
import type { CodeHost, Deployment } from './types.js'

const pending = new Set([
  'created',
  'waiting_for_resource',
  'preparing',
  'waiting_for_callback',
  'pending',
  'running',
  'canceling',
  'scheduled',
  'manual',
])
const failed = new Set(['failed', 'canceled'])
const complete = new Set(['success', 'skipped'])

const timeLeft = (deadline: number) => {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new Error('Host read reached its deadline')
  return Math.min(8000, remaining)
}

/**
 * The part of the code host that reads pipelines and deployments. An error is `unknown`, and never
 * that there was nothing.
 */
export function gitlabChecks({
  list,
  numberOf,
}: GitlabApi): Pick<CodeHost, 'commitChecks' | 'preview'> {
  return {
    commitChecks(commit, url, deadline): Deployment {
      const result = (state: Deployment['state'], contexts: string[] = []) => ({
        commit,
        state,
        contexts,
      })
      try {
        numberOf(url)
        const pipelines = list<{ id: number; sha: string; status: string }>(
          `pipelines?sha=${encodeURIComponent(commit)}`,
          timeLeft(deadline),
        )
        if (pipelines.some(({ sha }) => sha !== commit)) return result('unknown')
        const contexts = (states: Set<string>) =>
          pipelines.filter(({ status }) => states.has(status)).map(({ id }) => `Pipeline ${id}`)
        if (pipelines.some(({ status }) => pending.has(status)))
          return result('pending', contexts(pending))
        if (pipelines.some(({ status }) => failed.has(status)))
          return result('failed', contexts(failed))
        if (pipelines.some(({ status }) => !complete.has(status))) return result('unknown')
        return result(pipelines.length ? 'completed' : 'absent')
      } catch {
        return result('unknown')
      }
    },
    preview(url, head, site, deadline) {
      try {
        numberOf(url)
        const deployments = list<{
          id: number
          sha: string
          status: string
          environment?: { name?: string; external_url?: string }
        }>('deployments?order_by=id&sort=desc', timeLeft(deadline))
        for (const deployment of deployments
          .filter(({ sha }) => sha === head)
          .sort((a, b) => b.id - a.id)) {
          if (deployment.environment?.name?.toLowerCase() === 'production') continue
          if (pending.has(deployment.status)) return { state: 'pending' }
          const origin = webUrl(deployment.environment?.external_url ?? '')?.origin
          if (deployment.status === 'success' && origin && origin !== site)
            return { state: 'ready', origin }
        }
        return { state: 'absent' }
      } catch {
        return { state: 'unknown' }
      }
    },
  }
}
