// The words that the story of a run repeats in several of its events. story.ts has one entry for each event.

import { DOING } from '../against/prompt.js'
import { amountText } from '../metrics/value.js'
import type { Of } from '../run/interruption.js'
import { askedWords } from '../run/reply.js'
import type { Action } from '../seen/words.js'
import type { RunEvent } from '../state/events.js'
import { type OpposingCase, type Option, withCase } from '../state/opposing-case.js'
import { askedLine } from '../status/attention.js'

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

export interface Told {
  text: string
  short?: string
  details?: (string | undefined)[]
  /** Worth a line in the log of the repository, and not only in the story of the run. */
  matters?: boolean
}
/** What came before in the same run. */
export type Before = readonly RunEvent[]

/** The latest event of this type, or nothing when the run has none. */
export const last = <T extends RunEvent['type']>(events: Before, type: T) =>
  events.filter((event): event is Of<T> => event.type === type).at(-1)
/** What somebody wrote, apart from the words of wl around it. */
export const quoted = (text: string) => `“${text.trim()}”`
/** A commit as Git shows it in a line. */
export const commitName = (commit: string) => commit.slice(0, 7)
/** A number with its noun, which is another one only when it is irregular. */
export const amount = (value: number, one: string, many = `${one}s`) =>
  `${value} ${value === 1 ? one : many}`
/** What the readers of a build found, numbered as the person answers it. */
export const findingLines = (findings: Of<'headless.reviewed'>['findings']) =>
  findings.map(
    ({ file, line, note, angle, level }, index) =>
      `${index + 1}. ${file}:${line} ${note}${angle ? ` (${level}, ${angle})` : ''}`,
  )

/** The number of a goal and the ones that must not get worse. One that could not be read says its state. */
export const readingLines = ({ measure, guardrails }: Of<'goal.read'>['reading']) =>
  [measure, ...guardrails].map(
    (number) => `${number.metric}: ${number.state === 'value' ? amountText(number) : number.state}`,
  )

/** Who decided, as the event says it. Earlier versions did not. */
export function decidedBy({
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

/** Why a run stopped and what comes next. A question of the turn goes first, because it is what the person answers. */
export function stopped(
  { stop }: Of<'headless.stopped' | 'factory.stopped'>,
  before: Before,
): Told {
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

/** The events that say that wl did each thing. */
export const DONE_BY: Record<Action, readonly string[]> = {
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

const isCaseEvent = (event: RunEvent): event is Parameters<typeof withCase>[1] =>
  event.type.startsWith('decision.case-')
/** The person had the other side in front of them, which a later reader of the decision should know. */
export const withCaseAgainst = (option: Option | undefined) =>
  option ? `, after the case against ${DOING[option]}` : ''

/** The cases against each option that these events wrote. */
export const casesIn = (events: readonly RunEvent[]): OpposingCase[] =>
  events.reduce<OpposingCase[]>(
    (cases, each) => (isCaseEvent(each) ? withCase(cases, each) : cases),
    [],
  )
