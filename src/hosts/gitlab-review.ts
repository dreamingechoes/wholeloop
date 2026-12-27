// What GitLab says about a merge request under review: its jobs, its comments and who can write.
import { CliError, EXIT } from '../shared/errors.js'
import { asView, type GitlabApi, type MergeRequest } from './gitlab-api.js'
import { hostText } from './text.js'
import {
  type ChangeView,
  type CodeHost,
  ciOf,
  commitId,
  type HostCheck,
  type HostComment,
  type Observed,
} from './types.js'

interface Job {
  id: number
  name: string
  stage: string
  status: string
  allow_failure?: boolean
  web_url?: string
}

interface Note {
  id: number
  body: string
  type: string | null
  system: boolean
  resolved?: boolean
  author?: { username?: string }
  created_at: string
  updated_at?: string
  position?: { new_path?: string; new_line?: number; old_path?: string; old_line?: number }
}

/** From here an account can push a branch. */
const DEVELOPER = 30

const bucketOf = ({ status, allow_failure }: Job) =>
  status === 'success'
    ? 'pass'
    : status === 'failed'
      ? 'fail'
      : status === 'canceled'
        ? 'cancel'
        : status === 'skipped' || (status === 'manual' && allow_failure)
          ? 'skipping'
          : 'pending'

const unreadable = (what: string) =>
  new CliError(
    `Could not read ${what}.`,
    EXIT.refused,
    'check the merge request on the code host and try again.',
  )

const commentOf = (note: Note, mr: MergeRequest): HostComment => {
  const { position } = note
  const [path, line] = position?.new_line
    ? [position.new_path, position.new_line]
    : [position?.old_path, position?.old_line]
  const inline = note.type === 'DiffNote'
  return {
    id: `${inline ? 'inline' : 'comment'}:${note.id}`,
    kind: inline ? 'inline' : 'comment',
    author: note.author?.username ?? 'unknown reviewer',
    body: hostText(note.body.trim()),
    at: note.updated_at ?? note.created_at,
    url: `${mr.web_url}#note_${note.id}`,
    ...(path && line ? { path, line } : {}),
    ...(inline ? { requested: true } : {}),
  }
}

type Review = Pick<
  CodeHost,
  'reviewPull' | 'ownsPull' | 'pullRef' | 'reviewComments' | 'observe' | 'canWrite' | 'failedChecks'
>

/** The part of the code host that reads jobs, comments and who can write. */
export function gitlabReview({
  host,
  call,
  endpoint,
  api,
  list,
  numberOf,
  mrPath,
  read,
}: GitlabApi): Review {
  /** The pipeline that ran the published head, also when it ran its result merged with the target. */
  const pipelineOf = (mr: MergeRequest) => {
    const pipeline = mr.head_pipeline
    const head = asView(mr).headRefOid
    if (!pipeline || pipeline.sha === head) return pipeline ?? null
    const { parent_ids } = api<{ parent_ids?: string[] }>(`repository/commits/${pipeline.sha}`)
    return parent_ids?.includes(head) ? pipeline : null
  }
  const jobsOf = (pipeline: number) => list<Job>(`pipelines/${pipeline}/jobs`)
  const checkOf = (job: Job): HostCheck => {
    const bucket = bucketOf(job)
    let output: string | undefined
    if (bucket === 'fail' || bucket === 'cancel')
      try {
        output = call(['api', endpoint(`jobs/${job.id}/trace`), '--hostname', host]).slice(-12_000)
      } catch {
        // A job that never started has no log, and the person is told so.
      }
    return {
      name: job.name,
      workflow: job.stage,
      state: job.status.toUpperCase(),
      bucket,
      // The pipeline passes without a job that is allowed to fail.
      required: !job.allow_failure,
      ...(job.web_url ? { link: job.web_url } : {}),
      ...(output ? { output: hostText(output) } : {}),
    }
  }
  return {
    reviewPull(target) {
      try {
        const wanted = /^\d+$|^https?:/i.test(target)
          ? target
          : list<MergeRequest>(
              `merge_requests?${new URLSearchParams({ state: 'opened', scope: 'all', source_branch: target })}`,
            ).find((mr) => mr.source_branch === target)?.web_url
        const view = asView(read(wanted ?? ''))
        if (!commitId(view.headRefOid)) throw new Error('incomplete merge request')
        return view
      } catch {
        throw unreadable(`the pinned merge request ${target}`)
      }
    },
    // Reading it already refused one of another project.
    ownsPull: ({ url, number }) => numberOf(url) === number,
    pullRef: (number) => `refs/merge-requests/${number}/head`,
    reviewComments: ({ url }) => {
      try {
        const mr = read(url)
        return list<Note>(`${mrPath(url)}/notes?sort=asc&order_by=created_at`)
          .filter(({ system, body }) => !system && body.trim())
          .map((note) => commentOf(note, mr))
      } catch {
        throw unreadable(`the comments on ${url}`)
      }
    },
    observe(url): Observed {
      let mr: MergeRequest
      let observed: HostCheck[]
      let notes: Note[]
      let after: ChangeView
      try {
        mr = read(url)
        const pipeline = pipelineOf(mr)
        observed = pipeline ? jobsOf(pipeline.id).map(checkOf) : []
        notes = list<Note>(`${mrPath(url)}/notes?sort=asc&order_by=created_at`)
        after = asView(read(url))
      } catch {
        throw unreadable(`CI and the comments on ${url}`)
      }
      const view = asView(mr)
      if (after.headRefOid !== view.headRefOid || after.state !== view.state)
        throw unreadable('the merge request, which changed meanwhile')
      return {
        url,
        head: view.headRefOid,
        state: view.state,
        ...(view.isDraft === undefined ? {} : { draft: view.isDraft }),
        ci: ciOf(observed),
        checks: observed,
        comments: notes
          .filter(({ system, resolved, body }) => !system && !resolved && body.trim())
          .map((note) => commentOf(note, mr)),
        reviewDecision: null,
      }
    },
    canWrite(account) {
      try {
        // The search can also return similar names, so only the exact one counts.
        return list<{ username: string; access_level: number; state?: string }>(
          `members/all?query=${encodeURIComponent(account)}`,
        ).some(
          ({ username, access_level, state = 'active' }) =>
            username === account && state === 'active' && access_level >= DEVELOPER,
        )
      } catch {
        throw unreadable(`whether ${account} can write to the project`)
      }
    },
    failedChecks(commit) {
      if (!commitId(commit)) return []
      try {
        const [latest] = list<{ id: number }>(`pipelines?sha=${commit}`).sort((a, b) => b.id - a.id)
        return latest
          ? jobsOf(latest.id)
              .filter(({ status }) => status === 'failed')
              .map(({ name }) => name)
          : []
      } catch {
        return []
      }
    },
  }
}
