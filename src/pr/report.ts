// What wl pr answers. It is apart from what changes the host, so that a sentence never decides what
// is published.
import { formatCriteria } from '../build/criteria.js'
import { chainOn } from '../check/chosen.js'
import type { hostFor } from '../hosts/index.js'
import { metricLines } from '../metrics/read.js'
import { criterionLines } from '../plan/criteria.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { decisionLine } from '../policy/decision.js'
import { rulesLines } from '../rules/inventory.js'
import { type ActionSeen, unusual } from '../seen/words.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import type { RehearsalResult } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { readRunFile } from '../state/store.js'
import { followNext, nextForRepository } from '../status/next.js'
import type { Observed, Publication } from './publication.js'

const beforeChangeLines = (success: RehearsalResult[] | undefined) =>
  success?.length ? ['Success checks before the change:', ...formatCriteria(success).slice(1)] : []

function nextAfterPullRequest(store: string, root: string, slug: string, io: Io) {
  const next = nextForRepository(store, root, io.env)
  // The PR just opened is waiting for review. Point to wl next when it can report other work.
  const other = [next.action, ...next.also, ...next.elsewhere].some(
    (action) => action.slug && action.slug !== slug,
  )
  return other || next.more ? followNext(chainOn(root)) : ''
}

/**
 * The rehearsal that comes next when the spec has Success checks, and that its result, whatever
 * it is, goes in the reply: a session once ended with the pull request and kept a refusal to
 * itself (#269).
 */
function rehearsalLine(store: string, run: RunState): string | null {
  const success = parseSpec(readRunFile(store, run.id, 'spec.md') ?? '').sections.get(SUCCESS)
  if (!success || !criterionLines(success).length) return null
  return `Next: rehearse its Success checks with wl learn ${run.slug} --rehearse, then tell the person the result in your reply: rehearsed and passed, rehearsed and failed, or not rehearsed and why.`
}

type Open = ReturnType<ReturnType<typeof hostFor>['listOpen']>[number]

const reviewerLines = ({ reviewers, ownersFile }: Publication) =>
  reviewers.length ? [`Suggested reviewers: ${reviewers.join(', ')} (${ownersFile}).`] : []

/** Tell what happened to a pull request that was already open. */
export function reportOpen(
  publication: Publication,
  open: Open,
  observed: Observed,
  { followUp, marked, seen }: { followUp: boolean; marked: boolean; seen?: ActionSeen },
) {
  const { io, context, values, host, head, policy, rules, templateProblem } = publication
  const { root, store, run } = context
  const { beforeChange, metrics, observation } = observed
  const draft = marked ? false : (open.isDraft ?? null)
  if (values.json)
    printJson(io, 'wholeloop/pr@1', {
      host: host.id,
      url: open.url,
      number: open.number,
      draft,
      ...(seen ? { seen } : {}),
      existing: true,
      updated: followUp || values.update === true,
      rehearse: rehearsalLine(store, run),
      ...observation,
    })
  else
    io.out(
      [
        followUp
          ? `Pushed the follow-up ${head.slice(0, 7)} to the open ${host.change}: ${open.url}`
          : values.update
            ? `Updated the ${host.change} description: ${open.url}`
            : marked
              ? `Marked the ${host.change} ready for review: ${open.url}`
              : `A ${host.change} is already open${draft === false ? ' and ready for review' : draft ? ' as a draft' : ''}: ${open.url}${draft ? `\nTo mark it ready, run wl pr ${run.slug} --ready.` : ''}`,
        ...unusual(seen),
        ...(templateProblem ? [templateProblem] : []),
        ...beforeChangeLines(beforeChange),
        ...rulesLines(rules),
        ...(policy ? [decisionLine(policy)] : []),
        ...reviewerLines(publication),
        ...metricLines(metrics),
        rehearsalLine(store, run),
        nextAfterPullRequest(store, root, run.slug, io),
      ]
        .filter(Boolean)
        .join('\n'),
    )
}

/** Tell which pull request was opened and what to do next. */
export function reportCreated(
  publication: Publication,
  { url, number, seen }: { url: string; number: number; seen: ActionSeen },
  observed: Observed,
) {
  const { io, context, values, host, policy, rules, templateProblem } = publication
  const { root, store, run } = context
  const { beforeChange, metrics, observation } = observed
  if (values.json)
    printJson(io, 'wholeloop/pr@1', {
      host: host.id,
      url,
      number,
      seen,
      draft: !values.ready,
      existing: false,
      rehearse: rehearsalLine(store, run),
      ...observation,
    })
  else
    io.out(
      [
        `Opened ${values.ready ? 'a' : 'a draft'} ${host.change}: ${url}`,
        ...unusual(seen),
        ...(templateProblem ? [templateProblem] : []),
        ...rulesLines(rules),
        ...(policy ? [decisionLine(policy)] : []),
        ...reviewerLines(publication),
        ...beforeChangeLines(beforeChange),
        ...metricLines(metrics),
        rehearsalLine(store, run),
        nextAfterPullRequest(store, root, run.slug, io),
      ]
        .filter(Boolean)
        .join('\n'),
    )
}
