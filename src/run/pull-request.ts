// What a published pull request asks of its run: more work, the person, or nothing. A person who
// types wl run has read it, so some answers stop only a policy, which works alone (#510).
import { relevantLines } from '../check/summary.js'
import type { headlessStop } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { countingChecks, type HostCheck } from '../hosts/types.js'
import type { Policy } from '../policy/policy.js'
import {
  feedbackFor,
  forCurrentHead,
  type HostFeedback,
  unplacedFeedback,
  waitingComments,
} from '../pr/status.js'
import { seenLine } from '../seen/words.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'

type Stop = Value<typeof headlessStop>

const ask = (message: string, next: string): Stop => ({
  reason: 'person',
  message,
  next,
  step: 'pull request',
})

/** The end of a failure without what changes in every run: times, durations and commits. */
const signature = (output: string) =>
  relevantLines(output, Number.POSITIVE_INFINITY)
    .slice(-20)
    .map((line) =>
      line
        .replace(/\d{4}-\d\d-\d\d[T ][\d:.]+Z?/g, '')
        .replace(/\b[0-9a-f]{7,64}\b/g, '')
        .replace(/\d+(?:\.\d+)?\s*(?:ms|s|m)\b|\d+\.\d+/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .join('\n')

const repeats = (check: HostCheck, before: HostFeedback | undefined) =>
  before?.checks.some(
    ({ name, workflow, output }) =>
      name === check.name &&
      workflow === check.workflow &&
      signature(output ?? '') === signature(check.output ?? ''),
  )

/** Why the host's answer for the published head needs the person, or null when it does not. */
export function pullRequestStop(
  run: RunState,
  events: readonly RunEvent[],
  grant: Pick<Policy, 'points'>,
  person: boolean,
): Stop | null {
  const { pr, prObservation: seen, slug } = run
  if (
    !pr ||
    pr.head !== run.commit ||
    !seen ||
    run.merge ||
    run.integrated ||
    run.policyMerge?.commit
  )
    return null
  if (seen.head !== run.commit)
    return ask(
      `The host reports a different head ${seen.head}.`,
      `Review ${pr.url} before resuming.`,
    )
  if (seen.state !== 'OPEN')
    return ask(
      `The host reports the pull request is ${seen.state}.`,
      `Record the result with wl release ${slug}.`,
    )
  const wrong = run.seen?.find(
    ({ action, result }) => (action === 'draft' || action === 'ready') && result === 'different',
  )
  // Once the person said something about it, the work goes on with the pull request as it is.
  const said = (at: string) =>
    events.some(
      ({ type, at: when }) =>
        when > at && (type === 'factory.answered' || type === 'headless.replied'),
    )
  if (wrong && !person && !said(wrong.at))
    return ask(
      seenLine(wrong),
      `Look at ${pr.url}. Correct it there, or say how to go on with wl run ${slug} --reply "<what to do>".`,
    )
  // The rest was judged when this follow-up started, also when it continues after a crash.
  if (run.hostFeedback) return null
  const comment = unplacedFeedback(run, person)
  if (comment)
    return ask(
      `Review comment ${comment.id} from ${comment.author} needs the person: "${comment.body}"`,
      `Read and answer the comment at ${comment.url ?? pr.url}, then review the next change.`,
    )
  const checks = countingChecks(seen.checks)
  const kind = ({ required }: HostCheck) => (required ? 'Required check' : 'Check')
  const cancelled = checks.find(({ bucket }) => bucket === 'cancel')
  if (cancelled)
    return ask(
      `${kind(cancelled)} ${cancelled.name} was cancelled.`,
      `Inspect ${cancelled.link ?? pr.url} before resuming.`,
    )
  const failed = checks.filter(({ bucket }) => bucket === 'fail')
  const silent = failed.find(({ output }) => !output)
  if (silent)
    return ask(
      `${kind(silent)} ${silent.name} failed, but the code host returned no failure output.`,
      `Inspect ${silent.link ?? pr.url} before resuming.`,
    )
  if (person) return null
  const before = events
    .slice()
    .reverse()
    .find((event) => event.type === 'pr.followUp')
  const feedback = feedbackFor(run, false)
  const answered = new Set(before?.feedback.comments.map(({ id }) => id))
  if (
    before?.feedback.head === run.commit &&
    (failed.length || answered.size) &&
    !feedback?.comments.some(({ id }) => !answered.has(id))
  )
    return ask(
      `The follow-up changed nothing${failed[0] ? `, and ${kind(failed[0]).toLowerCase()} ${failed[0].name} still fails` : ''}.${run.why ? ` Its reason: ${run.why}` : ''}`,
      `Inspect ${failed[0]?.link ?? pr.url}, then continue with wl run ${slug} from your terminal.`,
    )
  const again = failed.find((check) => repeats(check, before?.feedback))
  if (again)
    return ask(
      `${kind(again)} ${again.name} fails with the same output after a follow-up.`,
      `Inspect ${again.link ?? pr.url}, then continue with wl run ${slug} from your terminal.`,
    )
  const inherited = failed.find(({ failsOnBase }) => failsOnBase)
  if (inherited && !feedback && forCurrentHead(run))
    return ask(
      `${kind(inherited)} ${inherited.name} also fails on the base commit ${run.base?.slice(0, 7)}, so this change did not break it.`,
      `Repair the base first, or continue with wl run ${slug} from your terminal.`,
    )
  if (feedback && !grant.points.includes('result'))
    return ask(
      'The host reported a failed required check or review finding. A follow-up needs authorization.',
      `Run wl run ${slug} from your terminal, or grant the result point.`,
    )
  return null
}

/** A host starts its checks a moment after a push. Until then, none does not mean that there is none. */
export const SETTLES_MS = 60_000

/**
 * What a draft that nobody read still waits for on its host, or null when nothing keeps it (#524). A
 * person who reviewed it could see the checks themselves, so only a review by angles waits.
 */
export function hostWait(run: RunState, events: readonly RunEvent[], now: number): string | null {
  const { pr, prObservation: seen } = run
  if (!pr || pr.head !== run.commit || seen?.head !== run.commit)
    return 'The draft waits for its host to show the last commit.'
  const checks = countingChecks(seen.checks)
  const open = checks.filter(({ bucket }) => !['pass', 'skipping'].includes(bucket))
  if (open.length)
    return `The draft waits for ${open.length === 1 ? 'a check' : `${open.length} checks`} of its host: ${open.map(({ name }) => name).join(', ')}.`
  const pushed = events.filter(({ type }) => type === 'pr.opened' || type === 'pr.updated').at(-1)
  return !checks.length && pushed && now - Date.parse(pushed.at) < SETTLES_MS
    ? 'The draft waits for its host to start the checks.'
    : null
}

/** Comments that only the person can answer, told once and after any work that does not need them. */
export function waitingStop(run: RunState): Stop | null {
  const waiting = waitingComments(run)
  const [first] = waiting
  if (!first) return null
  const others = waiting.length - 1
  return {
    ...ask(
      `Comment ${first.id} from ${first.author}, who cannot write to the repository, waits for you: "${first.body}"${others ? ` And ${others} more.` : ''}`,
      `Read it at ${first.url ?? run.pr?.url}. To address it, continue with wl run ${run.slug} from your terminal.`,
    ),
    comments: waiting.map(({ id }) => id),
  }
}
