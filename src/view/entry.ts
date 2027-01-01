// One piece of work as a person reads it, in the words that wl status, wl next and wl log already use
// for it (#600). Pure: whoever calls it has read the records.

import type { SkillInvoker } from '../agent/skill.js'
import { alteredLine } from '../build/altered.js'
import { confirmed } from '../confirm/standing.js'
import { tell } from '../log/story.js'
import { checkedByPerson, criterionLines, parseCriterion } from '../plan/criteria.js'
import { ownerOf } from '../plan/initiative.js'
import { UNREAD } from '../plan/reserved.js'
import { parseSpec } from '../plan/spec.js'
import { choiceName } from '../run/choice.js'
import { recordedHistory } from '../run/history.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { type Attention, oneLine } from '../status/attention.js'
import type { NextAction } from '../status/next.js'
import { describe, type StatusRun } from '../status/runs.js'
import { commandsIn } from './commands-in.js'
import { phasesOf } from './phases.js'
import type { ViewCost, ViewWork } from './report.js'
import { type Allowed, stoppedParts, tidy } from './stopped.js'

interface EntryInput {
  /** As wl status shows it. */
  run: StatusRun
  /** The same work with the phase of its own record, which a missing folder does not change. */
  state: RunState
  project: string
  /** All the work of the same project. */
  runs: readonly RunState[]
  events: readonly RunEvent[]
  /** The document that says what was agreed. */
  document: string
  attention: Attention
  next: NextAction | undefined
  invoke: SkillInvoker
  /** What its code host calls a pull request. */
  request: string
  cost: ViewCost
  allowed: Allowed
  store: string
  env: NodeJS.ProcessEnv
  /** The result of each reserved check that the reader may know. */
  reserved: readonly { text: string; passed: boolean }[]
  /** Lines of the record that cannot be read. */
  invalid: readonly number[]
}

const TITLE = 90

/** What a person would call it. The slug is always shown too. */
export function titleOf(
  { slug, tracker, research, outside }: RunState,
  events: readonly RunEvent[],
  document: string,
): string {
  const first = events[0]
  const written = parseSpec(document).title
  const words =
    tracker?.title ||
    research?.question ||
    (/^<.*>$/.test(written) ? '' : written) ||
    outside?.change?.title ||
    outside?.purpose ||
    (first?.type === 'plan.started' && first.idea) ||
    (first?.type === 'frame.started' && first.problem) ||
    slug.replaceAll('-', ' ').replace(/^./, (letter) => letter.toUpperCase())
  return oneLine(words, TITLE).line
}

/** Two spaces can be what a criterion is about, so a text of the spec is only cut. */
const shortened = (text: string, limit: number) =>
  text.length > limit ? `${text.slice(0, limit - 1)}…` : text

const MARKS = { test: 'test', command: 'command', app: 'app command' } as const

/** How the spec says that a criterion is checked, for one that nothing proved yet. */
function planned(line: string): string {
  const criterion = parseCriterion(line)
  if (!criterion) return ''
  return `by ${criterion.checks
    .map((check) =>
      check.kind === 'person'
        ? 'you'
        : `${MARKS[check.kind]} "${check.kind === 'test' ? check.name : check.command}"`,
    )
    .join(' and ')}`
}

function criteriaOf({ state, document }: EntryInput): ViewWork['criteria'] {
  if (state.kind !== 'change' || state.outside) return []
  const lines = criterionLines(parseSpec(document).sections.get('Acceptance criteria') ?? '')
  return lines.map((line) => {
    const criterion = parseCriterion(line)
    const text = criterion?.text ?? line
    const said = confirmed(state, line)
    if (said) return { text, state: said.met ? 'met' : 'not met', proof: `by you: ${said.note}` }
    const seen = state.lastCheck?.criteria?.find((result) => result.text === criterion?.text)
    // The output of a failed command can be long, and its first line says what went wrong.
    const proof = shortened(seen?.evidence.split('\n')[0] ?? planned(line), 200)
    if (seen?.status === 'passed') return { text, state: 'met', proof }
    if (seen?.status === 'failed') return { text, state: 'not met', proof }
    return {
      text,
      state: criterion && checkedByPerson(criterion) ? 'for the person' : 'not proven',
      proof,
    }
  })
}

function reviewOf({ gate, planReviews, modelReviews, specHash }: RunState): ViewWork['review'] {
  const built = gate?.reviews.at(-1)
  const read = modelReviews?.filter(({ scores }) => scores?.length).at(-1)?.scores
  const plan = specHash === null ? planReviews?.reviews.at(-1) : undefined
  const last = built ?? (read ? { scores: read, passed: undefined } : plan)
  if (!last?.scores.length) return undefined
  return {
    of: last === plan ? 'plan' : 'build',
    ...(last.passed === undefined ? {} : { passed: last.passed }),
    angles: last.scores.map((score) => ({
      angle: score.angle,
      score: score.score,
      ...('minimum' in score && score.minimum !== undefined ? { minimum: score.minimum } : {}),
      ...('client' in score ? { by: choiceName(score) } : {}),
    })),
  }
}

/** What went wrong in the last attempt, for work that stopped there. */
const failure = ({ lastCheck }: RunState) =>
  lastCheck && !lastCheck.passed
    ? [
        ...lastCheck.checks.filter(({ passed }) => !passed).map(({ name }) => `${name} failed.`),
        ...(lastCheck.criteria ?? [])
          .filter(({ status }) => status === 'failed')
          .map(({ text, evidence }) => `${text} ${evidence.split('\n')[0]}.`),
      ].join(' ')
    : ''

/** What it asks, with what a person needs to decide when it waits for them. */
function askOf(input: EntryInput): ViewWork['ask'] {
  const asked = questionOf(input)
  if (!asked || input.run.phase === 'missing') return asked
  return { ...tidy(asked, input.env), ...stoppedParts({ ...input, asked }) }
}

function questionOf(input: EntryInput): ViewWork['ask'] {
  const { run, state, attention, next } = input
  if (run.phase === 'missing')
    return {
      question: `The folder of ${input.project} is not at ${run.repo}.`,
      why: 'Its commands need that folder.',
      next: `If it moved, run wl repo moved ${run.repo} where it is now.`,
      commands: [],
    }
  const { stop, group } = attention
  if (stop) {
    const why = group === 'stopped' ? failure(state) : ''
    const commands = commandsIn(stop.next)
    return {
      question: stop.message.trim(),
      ...(why ? { why } : {}),
      next: stop.next,
      // Some stops only say to look at it, and this is where to look.
      commands: commands.length ? commands : [`wl log ${run.slug}`],
    }
  }
  if (group === 'working' || group === 'other' || !next) return undefined
  const why = group === 'stopped' ? failure(state) : ''
  return {
    question: next.text,
    ...(why ? { why } : {}),
    next: next.command,
    commands: [next.command],
  }
}

/** One piece of work, for the list and for its own page. */
export function entryOf(input: EntryInput): ViewWork {
  const { run, state, runs, events, document, attention, next, invoke, request, cost } = input
  const where = describe(run, runs, invoke, request)
  const says = attention.stop?.says ?? attention.text ?? where
  const ask = askOf(input)
  const review = reviewOf(state)
  const history = recordedHistory(state)
  const altered = state.lastCheck?.altered
  const follows = state.from ?? state.after ?? state.repairs
  const owner = state.scopeOf ?? ownerOf(state, runs) ?? state.partOf
  return {
    run: run.id,
    project: input.project,
    slug: run.slug,
    title: titleOf(state, events, document),
    kind: run.kind,
    group: attention.group,
    since: attention.since,
    says,
    ...(says === where ? {} : { state: where }),
    ...(ask ? { ask } : {}),
    ...(next && run.phase !== 'missing'
      ? { next: { text: next.text, command: next.command } }
      : {}),
    phases: phasesOf({
      run: state,
      runs,
      events,
      group: attention.group,
      decisionDue: Boolean(run.decisionDue),
      hasSuccess: Boolean(parseSpec(document).sections.get('Success')?.trim()),
    }),
    ...(history.length ? { history } : {}),
    criteria: criteriaOf(input),
    ...(review ? { review } : {}),
    ...(altered?.length ? { altered: altered.map(alteredLine) } : {}),
    ...(input.reserved.length
      ? {
          reserved: input.reserved.map(({ text, ...rest }) => ({ rule: text, ...rest })),
          ...(run.reserved?.by ? { reservedNote: UNREAD } : {}),
        }
      : {}),
    story: tell(events, { slug: run.slug, all: false }).map(({ at, text, short }) => ({
      at,
      text: oneLine(short ?? text, 240).line,
    })),
    cost,
    ...(run.pr ? { pullRequest: run.pr.url } : {}),
    ...(owner ? { partOf: owner.slug } : {}),
    ...(state.goalOf ? { goal: state.goalOf.run } : {}),
    ...(follows ? { follows: follows.slug } : {}),
    ...(run.outside ? { outside: true as const } : {}),
    ...(run.phase === 'missing' ? { missing: true as const } : {}),
    ...(input.invalid.length
      ? { unreadable: input.invalid.map((line) => `Line ${line} of its record cannot be read.`) }
      : {}),
  }
}
