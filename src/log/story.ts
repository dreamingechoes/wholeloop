// What a recorded event says to a person who was not there. It repeats the record and adds nothing:
// a field that an earlier version did not write is left out.

import { labelsOf } from '../against/lines.js'
import { DOING } from '../against/prompt.js'
import { namedFiles, unsettledText } from '../build/exact.js'
import { tally } from '../discover/results.js'
import { cardLine } from '../factory/move.js'
import { measuredLines, unmeasuredText } from '../goal/lines.js'
import { amountText } from '../metrics/value.js'
import { agreedLines } from '../plan/proposal.js'
import { ciWords } from '../pr/status.js'
import { choiceName } from '../run/choice.js'
import type { Of } from '../run/interruption.js'
import { askedWords } from '../run/reply.js'
import { scoresText } from '../run/review.js'
import { type Action, seenLine, seenWords } from '../seen/words.js'
import { quotedLine } from '../shared/text.js'
import type { RunEvent } from '../state/events.js'
import { isCase, type OpposingCase, type Option, withCase } from '../state/opposing-case.js'
import { askedLine } from '../status/attention.js'
import { turnFacts, turnText } from './turn.js'

export interface Entry {
  at: string
  run: string
  slug: string
  type: string
  text: string
  /** The question itself, when the message around it is long. */
  short?: string
  details?: string[]
  /** What was seen after an action that others see. */
  seen?: string
  seconds?: number
  tokens?: number | null
  /** The version of wl that started the turn, or null in a record of before. */
  wl?: string | null
}

interface Told {
  text: string
  short?: string
  details?: (string | undefined)[]
  /** Worth a line in the log of the repository, and not only in the story of the run. */
  matters?: boolean
}
/** What came before in the same run. */
type Before = readonly RunEvent[]
type Tell = { [T in RunEvent['type']]: ((event: Of<T>, before: Before) => Told | null) | null }

const last = <T extends RunEvent['type']>(events: Before, type: T) =>
  events.filter((event): event is Of<T> => event.type === type).at(-1)
const quoted = (text: string) => `“${text.trim()}”`
const commitName = (commit: string) => commit.slice(0, 7)
const amount = (value: number, one: string, many = `${one}s`) =>
  `${value} ${value === 1 ? one : many}`
const findingLines = (findings: Of<'headless.reviewed'>['findings']) =>
  findings.map(
    ({ file, line, note, angle, level }, index) =>
      `${index + 1}. ${file}:${line} ${note}${angle ? ` (${level}, ${angle})` : ''}`,
  )

const readingLines = ({ measure, guardrails }: Of<'goal.read'>['reading']) =>
  [measure, ...guardrails].map(
    (number) => `${number.metric}: ${number.state === 'value' ? amountText(number) : number.state}`,
  )

/** Who decided, as the event says it. Earlier versions did not. */
function decidedBy({
  policy,
  by,
  heard,
}: {
  policy?: { evidence: string }
  by?: string
  heard?: string
}) {
  if (policy) return ' by policy'
  if (by === 'agent') return ' by the agent, at the recorded approvals level'
  if (by !== 'person' && !heard) return ''
  return ` by the person${heard === 'unknown' ? ', without a check that they spoke' : ''}`
}

function stopped({ stop }: Of<'headless.stopped' | 'factory.stopped'>, before: Before): Told {
  if (stop.reason === 'endpoint') return { text: `Stopped. ${stop.message}`, matters: true }
  const started = before.map(({ type }) => type).lastIndexOf('headless.started')
  const turn = last(before.slice(started + 1), 'headless.turn')?.turn
  const asked = askedWords(stop, turn)
  const why = {
    person: 'Waited for the person',
    refused: 'Stopped by a refusal',
    limit: 'Stopped by a limit',
    timeout: 'Stopped by its time limit',
    client: 'Stopped by an error of its client',
  }[stop.reason]
  const question = asked ? askedLine(asked) : undefined
  return {
    text: asked
      ? `Asked the person: ${quoted(asked)}`
      : `${stop.project ? `Stopped by a problem of the project, not of the task (${stop.project.kind})` : stop.updated ? 'Stopped for a new wl' : stop.resumes ? 'Stopped at the end of the allowance of the day' : why}: ${stop.message}`,
    ...(question?.cut ? { short: `Asked the person: ${quoted(question.line)}` } : {}),
    details: [`Next: ${stop.next}`],
    matters: true,
  }
}

// Every type has an entry, so a new event cannot be left out of the log without a decision. Null
// means that another entry already tells it, or that it only matters to wl.
const TELL: Tell = {
  'discover.started': ({ question }) => ({
    text: `Research started: ${question}`,
    matters: true,
  }),
  'discover.asked': ({ source, answered }) => ({
    text: answered ? `Asked ${source}` : `${source} did not answer`,
  }),
  'discover.checked': null,
  'step.forecast': null,
  'guide.given': ({ step, name, file, client, model }) => ({
    text: `Guide of the ${step}: ${name}${file ? `, from ${file}` : ''}${client && model ? ` (${choiceName({ client, model })})` : ''}`,
  }),
  'discover.finished': () => ({ text: 'Brief finished', matters: true }),
  'discover.angle': ({ angle, source, question, skipped }) => ({
    text: skipped ? `Angle ${angle} left out` : `Angle ${angle}, from ${source}: ${question}`,
    details: [skipped],
  }),
  'discover.angle-reading': null,
  'discover.angle-asked': ({ reader, source, answered }) => ({
    text: `${reader} ${answered ? `asked ${source}` : `got no answer from ${source}`}`,
  }),
  'discover.angle-found': null,
  'discover.angle-read': null,
  'discover.angle-looked': null,
  'discover.angle-turn': ({ angle, refutes, client, model, seconds, tokens, problem }) => ({
    text: `${refutes ? 'Second look at' : 'Reader of'} ${angle} ended (${choiceName({ client, model })}, ${seconds}s, ${tokens ?? 'unknown'} output tokens)`,
    details: [problem],
  }),
  'discover.verifying': null,
  'discover.result': null,
  'discover.verified': ({ check, problem }, before) => {
    // Every result of this check, the last one for each finding.
    const given = new Map(
      before.flatMap((event) =>
        event.type === 'discover.result' && event.check === check
          ? [[event.finding, event] as const]
          : [],
      ),
    )
    const answer = given.get(null)
    given.delete(null)
    const by = last(before, 'discover.verifying')
    return {
      text: `Brief checked${by ? ` by ${choiceName(by)}` : ''}: ${given.size ? `findings ${tally([...given.values()])}` : 'no finding was judged'}${answer ? `, answer ${answer.result}` : ''}`,
      details: [problem],
      matters: true,
    }
  },
  'frame.started': ({ problem }) => ({ text: `Problem framed: ${problem}`, matters: true }),
  'goal.started': ({ goal }) => ({ text: `Goal started: ${goal}`, matters: true }),
  'goal.checked': ({ reading, ready }) => ({
    text: `Goal measured before its agreement${ready ? '' : ', and it cannot be agreed yet'}`,
    details: readingLines(reading),
  }),
  'goal.agreed': ({ terms, heard }) => ({
    text: `Goal agreed${decidedBy({ heard })}: ${terms.measure.metric} ${terms.measure.target}, in at most ${amount(terms.attempts, 'attempt')} until ${terms.until}`,
    matters: true,
  }),
  'goal.read': ({ reading }) => ({
    text: `Goal measured${reading.commit ? ` at ${commitName(reading.commit)}` : ''}`,
    details: readingLines(reading),
  }),
  'goal.ended': ({ reason, number, note }) => ({
    text: `Goal ${reason === 'met' || reason === 'dropped' ? reason : `ended, ${reason}`}, at ${amountText(number)}${note ? `: ${note}` : ''}`,
    matters: true,
  }),
  'decision.case-started': null,
  'decision.case-point': null,
  'decision.case-settled': null,
  'decision.case-ended': (event, before) => {
    const own = [...before, event].reduce<OpposingCase[]>(
      (cases, each) => (isCaseEvent(each) ? withCase(cases, each) : cases),
      [],
    )
    const written = own.find(({ id }) => id === event.case)
    if (!written) return null
    const { option, points, problem } = written
    return {
      text: isCase(written)
        ? `Read the case against ${DOING[option]}: ${points.length} ${points.length === 1 ? 'point' : 'points'}`
        : `No case against ${DOING[option]}: ${problem ?? 'its reader recorded nothing.'}`,
      details: points.map(({ point, evidence }) => `${point} (${labelsOf(written, evidence)})`),
    }
  },
  'frame.decided': ({ decision, note, heard, against }) => ({
    text: `Decided ${decision}${heard ? decidedBy({ heard }) : ''}${withCaseAgainst(against)}: ${note}`,
    matters: true,
  }),
  'plan.started': ({
    tracker,
    idea,
    kind,
    requeuedFrom,
    maintenance,
    signal,
    goalOf,
    chosen,
    criteria,
  }) => ({
    text: maintenance
      ? `Started from the maintenance routine ${maintenance.routine}${maintenance.policy ? ', under the policy' : ''}: ${quoted(tracker?.title ?? maintenance.item)}`
      : goalOf
        ? `Started for the goal ${goalOf.slug}${goalOf.policy ? ', under the policy' : ''}${idea ? `: ${idea}` : ''}`
        : signal
          ? `Started from the signal ${signal.item} of ${signal.source}: ${quoted(tracker?.title ?? signal.item)}`
          : tracker
            ? `Taken from the queue${requeuedFrom ? ` again, after ${requeuedFrom.slug}` : ''}: ${quoted(tracker.title)}`
            : `${kind === 'initiative' ? 'Initiative' : 'Plan'} started${idea ? `: ${idea}` : ''}`,
    details: [
      chosen && `Why now: ${chosen}`,
      criteria && 'It has no acceptance criteria, so its plan proposes them.',
      tracker?.url || undefined,
    ],
    matters: true,
  }),
  'plan.checked': null,
  'plan.reviewed': ({ result: { round, passed, scores, findings, asked } }) => ({
    text: `Reviewed the text, round ${round}${passed === undefined ? '' : passed ? ', and it passed' : asked ? ', and it needs the person' : ', and it did not pass'}${scores.length ? `. ${scoresText(scores)}` : ''}`,
    details: findingLines(findings),
    matters: true,
  }),
  'plan.review-extended': ({ rounds }) => ({
    text: `The person allowed ${amount(rounds, 'round')} for the review of the text`,
    matters: true,
  }),
  'plan.approved': (event) => ({
    text: `${event.slices ? 'Initiative' : 'Spec'} approved${decidedBy(event)}${event.difficulty ? ` as ${event.difficulty.level}` : ''}${event.slices ? `, with ${amount(event.slices.length, 'slice')}` : ''}${event.scopes ? ` in ${amount(event.scopes.length, 'scope')}` : ''}${event.reserved ? `, with ${amount(event.reserved.count, 'reserved check')}` : ''}`,
    details: [event.policy?.evidence, ...(event.criteria ? agreedLines(event.criteria) : [])],
    matters: true,
  }),
  'plan.publication-shown': null,
  'plan.published': ({ item: { slice, title, evidence, url, file } }) => ({
    text: `${evidence === 'observed' ? 'Published' : 'Prepared'} ${slice ?? 'the milestone'}: ${title}`,
    details: [url ?? file],
    matters: true,
  }),
  'scope.started': ({ initiative }) => ({
    text: `Started as a scope of ${initiative.slug}`,
    matters: true,
  }),
  'scope.approved': ({ scope: { delivers, metrics, flag }, slices }, before) => ({
    text: `${last(before, 'scope.approved') ? 'Changed' : 'Approved'} with its initiative, with ${amount(slices.length, 'slice')}: ${delivers}`,
    details: [
      ...(metrics.length ? [`Measured by ${metrics.join(', ')}`] : []),
      ...(flag ? [`Released behind ${flag}`] : []),
    ],
  }),
  'build.settings-requested': null,
  'build.settings-decided': null,
  'build.preparing': null,
  'build.preparation-cleared': null,
  'build.setup': null,
  'build.started': ({ branch }) => ({ text: `Build started on ${branch}`, matters: true }),
  'check.recorded': ({ attempt, passed, checks, criteria, goal, reserved, ignored }) => {
    const failed = [
      ...checks.filter((check) => !check.passed).map(({ name }) => name),
      ...(criteria ?? []).filter(({ status }) => status === 'failed').map(({ text }) => text),
      ...(reserved?.failed ?? []),
      ...(ignored?.needed
        ? [`it needs ${namedFiles(ignored.files, ignored.count)}, which Git ignores`]
        : []),
      ...(goal && goal.result !== 'gain' ? [`it does not help ${goal.goal.slug}`] : []),
    ]
    return {
      text: `Check ${attempt} ${passed ? 'passed' : `failed${failed.length ? `: ${failed.join('; ')}` : ''}`}${reserved?.tested === false ? ', without another visible test' : ''}`,
      ...(goal ? { details: measuredLines(goal) } : {}),
      matters: !passed,
    }
  },
  'goal.unmeasured': ({ unmeasured }) => ({ text: unmeasuredText(unmeasured), matters: true }),
  'goal.allowed': () => ({
    text: 'The person let the change edit how its goal is measured',
    matters: true,
  }),
  'goal.continued': ({ idea }) => ({
    text: `Goal goes on with a new idea: ${idea}`,
    matters: true,
  }),
  'reserved.written': ({ count, left, writer, grant, problem }) => ({
    text: problem
      ? `No reserved check was written: ${problem}`
      : `${choiceName(writer)} wrote ${count || 'no'} reserved ${count === 1 ? 'check' : 'checks'}${left ? `, and ${left} more ${left === 1 ? 'was' : 'were'} taken away` : ''}${grant || !count ? '' : ', for the person to approve'}`,
    matters: true,
  }),
  'reserved.extended': () => ({
    text: 'The person let the builder go on after a reserved check',
    matters: true,
  }),
  'reserved.accepted': ({ note }) => ({
    text: `The person took the change with a reserved check that failed: ${note}`,
    matters: true,
  }),
  'check.unsettled': ({ files }) => ({ text: unsettledText(files), matters: true }),
  'check.unable': ({ checks }) => ({
    text: `The checks could not run: ${checks.map(({ name, reason }) => `${name}, ${reason}`).join('; ')}`,
    matters: true,
  }),
  'check.baseline': ({ passed }) =>
    passed ? null : { text: 'The base failed its checks', matters: true },
  'build.committed': (event) => ({
    text: event.reworded
      ? `Commit message changed, now ${commitName(event.commit)}`
      : `Committed ${commitName(event.commit)}${event.policy ? ', approved by policy' : ''}`,
    details: [event.policy?.evidence],
    matters: true,
  }),
  'build.noted': ({ note }) => ({ text: `Noted: ${note}` }),
  'build.unreproduced': ({ found: { tried, missing } }) => ({
    text: `Could not reproduce the failure. Tried: ${tried} Missing: ${missing}`,
  }),
  'build.answered': ({ finding, reason, spec }) => ({
    text: `${spec ? 'The build needs another spec' : 'The build kept its code'} for finding ${finding}: ${reason}`,
    matters: true,
  }),
  'build.replanned': ({ replanned: { findings } }) => ({
    text: `Opened the plan again for ${findings.length} ${findings.length === 1 ? 'finding' : 'findings'} of the review`,
    details: findings.map(({ file, line, note, reason }) => `${file}:${line} ${note} ${reason}`),
    matters: true,
  }),
  'build.kept': ({ commit }) => ({
    text: `Kept ${commitName(commit)}, with a reason for every finding`,
    matters: true,
  }),
  'build.reviewed': ({ result: { round, passed, scores, findings } }) => ({
    text: `Review round ${round} ${passed ? 'passed' : 'did not pass'}${scores.length ? `. ${scoresText(scores)}` : ''}`,
    details: findingLines(findings),
    matters: true,
  }),
  'review.extended': ({ rounds }) => ({
    text: `The person allowed ${amount(rounds, 'review round')}`,
    matters: true,
  }),
  'review.accepted': ({ accepted: { note } }) => ({
    text: `The person accepted what the review left open: ${note}`,
    matters: true,
  }),
  'notes.retired': null,
  'pr.observed': ({ observation }, before) => {
    const seen = last(before, 'pr.observed')?.observation
    const known = new Set(seen?.comments.map(({ id }) => id))
    const comments = observation.comments.filter(({ id }) => !known.has(id)).length
    const words = observation.state === 'OPEN' ? ciWords(observation) : undefined
    const same = seen?.head === observation.head && words === ciWords(seen)
    const told = [
      ...(words && !same ? [words] : []),
      ...(comments ? [amount(comments, 'new comment')] : []),
    ]
    return told.length
      ? { text: `Pull request: ${told.join(', ')}`, matters: /failed/.test(words ?? '') }
      : null
  },
  'pr.followUp': ({ feedback }) => ({
    text: `Follow-up from the pull request: ${amount(feedback.checks.length, 'check')} and ${amount(feedback.comments.length, 'comment')}`,
    matters: true,
  }),
  'pr.opened': ({ url }) => ({ text: `Pull request opened: ${url}`, matters: true }),
  'pr.ready': ({ policy }) => ({
    text: `Pull request marked ready${decidedBy({ policy })}`,
    details: [policy?.evidence],
    matters: true,
  }),
  'factory.worktree': null,
  'factory.stopped': stopped,
  'factory.commented': ({ state }) =>
    state === 'sent'
      ? { text: 'Commented on the tracker item' }
      : state === 'unconfirmed'
        ? { text: 'Sent a comment to the tracker item, and nobody knows if it arrived' }
        : null,
  // What was seen goes next to what was done.
  'factory.seen': null,
  'factory.moved': ({ card }) =>
    card.outcome === 'attempted'
      ? null
      : card.outcome === 'moved'
        ? { text: `Its card moved to ${card.name}` }
        : { text: cardLine(card) ?? '' },
  'factory.watch-started': null,
  'factory.passed': null,
  'factory.paused': null,
  'factory.unpaused': null,
  'factory.watch-ended': null,
  // The stop before it says the same. Only the notification is new.
  'factory.escalated': null,
  'factory.notified': ({ state }) =>
    state === 'attempted'
      ? null
      : { text: state === 'sent' ? 'The person was notified' : `Notification ${state}` },
  'factory.answered': ({ text }) => ({ text: `Answered: ${quoted(text)}`, matters: true }),
  'factory.resumed': null,
  'factory.answer-refused': ({ message }) => ({
    text: `The answer could not be used: ${message}`,
    matters: true,
  }),
  'headless.started': ({ client, model, steps }, before) => {
    const resumed = last(before, 'headless.started') ? 'Run continued' : 'Run started'
    const choices = steps
      ? [
          ...(['plan', 'build', 'review'] as const).map((step) => {
            const choice = steps[step]
            return choice && `${step} with ${choiceName(choice)}`
          }),
          ...(['easy', 'hard'] as const).map((level) => {
            const choice = steps.levels?.[level]
            return choice && `${level} builds with ${choiceName(choice)}`
          }),
        ]
      : [choiceName({ client, model })]
    return { text: `${resumed}: ${choices.filter(Boolean).join(', ')}` }
  },
  'headless.turn-started': null,
  'headless.client': null,
  'headless.conversation': null,
  'headless.interrupted': ({ interruption: { step, review }, found, done }) => ({
    text: `Continued after an interruption${step ? ` of the ${review ? 'review' : step}` : ''}`,
    details: [...found, ...done],
    matters: true,
  }),
  'headless.turn': ({ turn }, before) => ({ text: turnText(turn, before) }),
  'headless.moved-up': ({ from, to, after, attempts }) => ({
    text: `Moved up from ${from} to ${to} after ${attempts} failed attempts. ${choiceName(after)} goes on with the build`,
    matters: true,
  }),
  'headless.reviewed': ({ findings, commit, scores }) => ({
    text: `${scores ? `Reviewed ${commitName(commit)} from ${amount(scores.length, 'angle')}` : `Another model reviewed ${commitName(commit)}`}: ${findings.length ? amount(findings.length, 'finding') : 'no findings'}${scores ? `. ${scoresText(scores)}` : ''}`,
    details: findingLines(findings),
    matters: true,
  }),
  'headless.stopped': stopped,
  'headless.refused': ({ message }) => ({ text: `wl refused a command: ${message}` }),
  'headless.replied': ({ text }, before) =>
    text !== undefined && last(before, 'factory.answered')?.text === text
      ? null
      : { text: `Answered${text ? `: ${quoted(text)}` : ''}`, matters: true },
  'task.noted': ({ note }) => (note ? { text: note, matters: true } : null),
  'task.accepted': () => ({
    text: 'Its task changed, and the person goes on with the work as it is',
    matters: true,
  }),
  'policy.reviewed': ({ review: { findings } }) => ({
    text: `Reviewed by the person: ${findings.length ? amount(findings.length, 'finding') : 'no findings'}`,
    details: findings,
    matters: true,
  }),
  'policy.overridden': ({ point, note }) => ({
    text: `The person replaced the decision at ${point}: ${note}`,
    matters: true,
  }),
  'policy.integrated': ({ branch, commit, policy }) => ({
    text: `Integrated into ${branch} as ${commitName(commit)}, by policy`,
    details: [policy.evidence],
    matters: true,
  }),
  'policy.merging': ({ branch, head, method, queued, policy }) => ({
    text: `${queued ? 'Asked for its place in the queue of' : 'Asked for its merge into'} ${branch}: ${commitName(head)}, with ${method}, by policy`,
    details: [policy.evidence],
    matters: true,
  }),
  'policy.not-merged': ({ reason }) => ({ text: `Not merged: ${reason}`, matters: true }),
  'policy.merged': ({ commit }) => ({
    text: `Merged as ${commitName(commit)}, by policy`,
    matters: true,
  }),
  'policy.merge-checked': ({ pipeline, checks, broke }) => ({
    text:
      pipeline === 'passed'
        ? 'The pipeline passed after the merge'
        : pipeline === 'absent'
          ? 'No pipeline ran after the merge'
          : `The pipeline failed after the merge${checks.length ? `: ${checks.join(', ')}` : ''}${broke ? '' : '. It had not passed before either'}`,
    matters: true,
  }),
  'policy.reverting': ({ url }) => ({
    text: `Opened a draft that takes the merge back: ${url}`,
    matters: true,
  }),
  'policy.not-reverted': ({ reason }) => ({
    text: `The merge could not be taken back: ${reason}`,
    matters: true,
  }),
  'policy.revert-merging': ({ url, head }) => ({
    text: `Asked for the merge that takes it back: ${url}, ${commitName(head)}`,
    matters: true,
  }),
  'policy.reverted': ({ commit }) => ({
    text: `The merge was taken back as ${commitName(commit)}`,
    matters: true,
  }),
  'policy.merge-over': ({ by }) => ({
    text:
      by === 'person'
        ? 'The person said that the factory goes on'
        : 'The default branch passes its checks again',
    matters: true,
  }),
  'build.reopened': ({ update }) => ({
    text: update ? 'Build reopened to bring its base in' : 'Build reopened for a follow-up',
    matters: true,
  }),
  'build.updating': ({ conflicts }) =>
    conflicts.length
      ? { text: `Its base conflicts in ${conflicts.join(', ')}`, matters: true }
      : null,
  'pr.updated': ({ commit }) => ({
    text: `Pull request updated to ${commitName(commit)}`,
    matters: true,
  }),
  'pr.body-updated': ({ section }) => ({
    text: `Pull request description changed${section ? ` in ${section}` : ''}`,
  }),
  'pr.closed': () => ({ text: 'Pull request closed without a merge', matters: true }),
  'outcome.started': ({ change, since, purpose }) => ({
    text: `Followed from ${change ? `its merge, ${commitName(change.commit)}` : `${since}, declared by the person`}. Not built with wl`,
    details: [purpose],
    matters: true,
  }),
  'branch.started': ({ branch, commit, checks }) => ({
    text: `The checks passed on ${commitName(commit)} of ${branch}. Not built with wl`,
    details: [checks.map(({ name }) => name).join(', ')],
    matters: true,
  }),
  'branch.checked': ({ commit }) => ({ text: `The checks passed on ${commitName(commit)}` }),
  'outcome.updated': ({ purpose }) => ({ text: `Its purpose: ${purpose}` }),
  'outcome.written': () => ({ text: 'The person agreed what to measure', matters: true }),
  'run.done': ({ note }) => ({ text: `Done${note ? `: ${note}` : ''}`, matters: true }),
  'run.dropped': ({ reason }) => ({ text: `Dropped: ${reason}`, matters: true }),
  'pr.merged': ({ commit }) => ({ text: `Merged as ${commitName(commit)}`, matters: true }),
  'criterion.confirmed': ({ confirmation: { criterion, met, note } }) => ({
    text: `Checked by the person, ${met ? 'met' : 'not met'}: ${criterion}`,
    details: [note],
    matters: true,
  }),
  'learn.checked': null,
  'learn.slice-completed': () => ({ text: 'Slice complete', matters: true }),
  'learn.checkpoint': ({ checkpoint: { day } }) => ({ text: `Measured at D+${day}` }),
  'learn.flag-removal': null,
  'learn.next-task': ({ task: { title, url } }) =>
    url ? { text: `Made the task of what follows: ${title} (${url})`, matters: true } : null,
  'learn.board-shown': null,
  'errors.read': ({ reading: { errors } }, before) => {
    const seen = before.flatMap((event) =>
      event.type === 'errors.read' ? event.reading.errors : [],
    )
    const added = errors.filter(({ id }) => !seen.some((error) => error.id === id))
    return added.length
      ? {
          text: `New errors: ${added.map(({ id }) => id).join(', ')}`,
          details: added.map(({ id, title }) => `${id}: ${quotedLine(title)}`),
          matters: true,
        }
      : null
  },
  'errors.known': ({ error: { id, note } }) => ({
    text: `Marked error ${id} as known by the person`,
    details: [note],
  }),
  'learn.board': ({ evidence, url, file }, before) => ({
    text:
      evidence === 'prepared'
        ? 'Prepared the text of the board'
        : before.some((event) => event.type === 'learn.board' && event.url === url)
          ? 'Updated the board'
          : evidence === 'observed'
            ? 'Created the board'
            : 'Recorded the address of the board',
    details: [url ?? file],
    matters: true,
  }),
  'release.launch': null,
  'release.deployment-pending': null,
  'release.deployment-settled': null,
  'policy.released': ({ policy }) => ({
    text: 'Its release was recorded, by policy',
    details: [policy.evidence],
    matters: true,
  }),
  'rollout.updated': ({ rollout: { flag, exposure, held, pending }, policy }) =>
    policy
      ? {
          text: `${flag} goes ${pending?.decision === 'rollback' ? 'back' : 'on'} to ${pending?.percent}%, by policy`,
          details: [policy.evidence],
          matters: true,
        }
      : held
        ? { text: `${flag} waits for the person: ${held.reason}` }
        : exposure.percent === null
          ? null
          : { text: `${flag} read at ${exposure.percent}%` },
  'metric.defined': null,
  'metric.read': null,
  'metric.tool-defined': null,
  'metric.tool-read': null,
  'integration.tool-requested': null,
  'integration.prepared': null,
  'success.before-change': null,
  'success.rehearsed': ({ success }) => ({
    text: `Success rehearsed: ${success.filter(({ status }) => status === 'passed').length} of ${success.length} passed`,
  }),
  'rehearse.refused': null,
  'learn.recorded': ({ decision, note, against, policy }) => ({
    text: `Decided to ${decision}${policy ? ', by policy' : ''}${withCaseAgainst(against)}${note ? `: ${note}` : ''}`,
    matters: true,
  }),
}

const isCaseEvent = (event: RunEvent): event is Parameters<typeof withCase>[1] =>
  event.type.startsWith('decision.case-')
/** The person had the other side in front of them, which a later reader of the decision should know. */
const withCaseAgainst = (option: Option | undefined) =>
  option ? `, after the case against ${DOING[option]}` : ''

/** The events that say that wl did each thing. */
const DONE_BY: Record<Action, readonly string[]> = {
  draft: ['pr.opened'],
  ready: ['pr.ready'],
  merge: ['policy.merging', 'policy.merged', 'policy.not-merged'],
  release: ['policy.released'],
  flag: ['rollout.updated'],
  card: ['factory.moved'],
  task: ['learn.next-task'],
  comment: ['factory.commented'],
  notice: ['factory.notified'],
}

/** The recorded events of one run as entries, in the order they were recorded. */
export function tell(
  events: readonly RunEvent[],
  { slug, all, since }: { slug: string; all: boolean; since?: string },
): Entry[] {
  const entries: Entry[] = []
  events.forEach((event, index) => {
    if (since && event.at < since) return
    if (event.type === 'factory.seen') {
      const { seen } = event
      const done = entries.filter(({ type }) => DONE_BY[seen.action].includes(type)).at(-1)
      // Next to what was done. A later look at the same thing is news of its own.
      if (done && !done.seen) done.seen = seenWords(seen)
      else if (all || seen.result === 'different')
        entries.push({ at: event.at, run: event.run, slug, type: event.type, text: seenLine(seen) })
      return
    }
    const say = TELL[event.type] as ((event: RunEvent, before: Before) => Told | null) | null
    const told = say?.(event, events.slice(0, index))
    if (!told || !(all || told.matters)) return
    const details = (told.details ?? []).filter((line) => line !== undefined)
    entries.push({
      at: event.at,
      run: event.run,
      slug,
      type: event.type,
      text: told.text,
      ...(told.short ? { short: told.short } : {}),
      ...(details.length ? { details } : {}),
      ...(event.type === 'headless.turn' ? turnFacts(event.turn, events.slice(0, index)) : {}),
    })
  })
  return entries
}
