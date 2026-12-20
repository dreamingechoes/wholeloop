// A follow-up uses the host's reading of the published head and comments since the checked build.
import type { RunContext } from '../build/context.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import type { hostFeedback } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import { hostFor } from '../hosts/index.js'
import type { HostComment, PrObservation } from '../hosts/types.js'
import { ask, relativePolicyPath } from '../policy/policy.js'
import { git } from '../shared/git.js'
import type { RunState } from '../state/project.js'
import { appendEvent, readRun } from '../state/store.js'

export type HostFeedback = Value<typeof hostFeedback>
export function readPrStatus({ root, store, run }: RunContext, io: Io) {
  if (!run.pr) return ask('This run has no pull request yet.')
  const observation = hostFor(root, io.env, run.pr.url).observe(run.pr.url)
  const committed = readRun(store, run.id)
    .slice()
    .reverse()
    .find((event) => event.type === 'build.committed')
  const comments = observation.comments
    .filter(({ at }) => !committed || at >= committed.at)
    .map((comment) => {
      if (!comment.path || !comment.line || relativePolicyPath(comment.path) !== comment.path)
        return withoutLocation(comment)
      // The host can report outdated locations after a rebase. Only a file at the pinned head or
      // its recorded base can be placed in a follow-up brief.
      for (const sha of [observation.head, run.base]) {
        if (!sha) continue
        try {
          git(root, ['cat-file', '-e', `${sha}:${comment.path}`])
          return comment
        } catch {
          /* The other side may hold a removed file. */
        }
      }
      return withoutLocation(comment)
    })
  const status = { ...observation, comments }
  if (JSON.stringify(run.prObservation) !== JSON.stringify(status))
    appendEvent(store, run.id, root, { type: 'pr.observed', observation: status })
  return status
}
function withoutLocation({ path: _path, line: _line, ...comment }: HostComment) {
  return comment
}

export function prStatusLines(observation: PrObservation) {
  return [
    `${observation.url} at ${observation.head}: ${observation.state}, CI ${observation.ci}.`,
    ...observation.checks.map(
      (check) =>
        `- ${check.name}: ${check.state}${check.required ? ' (required)' : ''}${check.output ? `\n${check.output}` : ''}`,
    ),
    ...observation.comments.map(
      (comment) =>
        `- ${comment.id} ${comment.author}${comment.path ? ` at ${comment.path}:${comment.line}` : ''}: ${comment.body}`,
    ),
    ...(observation.reviewDecision ? [`Review: ${observation.reviewDecision}.`] : []),
  ]
}
export function printPrStatus(context: RunContext, io: Io, json?: boolean) {
  const observation = readPrStatus(context, io)
  if (json)
    printJson(io, 'wholeloop/pr-status@1', {
      host: hostFor(context.root, io.env, context.run.pr?.url).id,
      run: context.run.id,
      slug: context.run.slug,
      observation,
    })
  else io.out(prStatusLines(observation).join('\n'))
}

// A status for an old published head must never drive another build after a new local commit.
function forCurrentHead(run: RunState) {
  return run.pr &&
    run.pr.head === run.commit &&
    run.prObservation?.head === run.commit &&
    run.prObservation.state === 'OPEN'
    ? run.prObservation
    : undefined
}
export function unplacedFeedback(run: RunState) {
  return forCurrentHead(run)?.comments.find(
    (comment) => !comment.path || !comment.line || comment.body.includes('?'),
  )
}
export function feedbackFor(run: RunState): HostFeedback | undefined {
  const observation = forCurrentHead(run)
  if (!observation || unplacedFeedback(run)) return undefined
  const checks = observation.checks.filter((check) => check.required && check.bucket === 'fail')
  const comments = observation.comments.filter(
    (comment) => comment.requested || comment.kind === 'comment',
  )
  return checks.length || comments.length ? { head: observation.head, checks, comments } : undefined
}
export function feedbackBrief(feedback: HostFeedback) {
  return [
    `# Host feedback at ${feedback.head}`,
    '',
    ...feedback.checks.map(
      (check) =>
        `## Required check: ${check.name}\n${check.state}${check.link ? ` — ${check.link}` : ''}\n\n${check.output ?? 'The host returned no failure log.'}`,
    ),
    ...feedback.comments.map(
      (comment) =>
        `## ${comment.id}\n${comment.path}:${comment.line} — ${comment.author}\n${comment.body}`,
    ),
    '',
  ].join('\n')
}
