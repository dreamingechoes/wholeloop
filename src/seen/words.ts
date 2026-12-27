// How a person reads what was seen after each action (#690).

import type { Value } from '../contracts/schema.js'
import type { actionSeen, actionSeenRecord } from '../contracts/seen.js'
import type { RunState } from '../state/run-state.js'

export type ActionSeen = Value<typeof actionSeen>
export type ActionSeenRecord = Value<typeof actionSeenRecord>
export type Action = ActionSeen['action']

const DID: Record<Action, (asked: string) => string> = {
  draft: (asked) => `Its pull request was opened, ${asked}`,
  ready: () => 'Its pull request was marked ready',
  merge: (asked) => `It was merged into ${asked}`,
  release: () => 'Its release was recorded',
  flag: (asked) => `Its flag was taken to ${asked}`,
  card: (asked) => `Its card was moved to ${asked}`,
  task: (asked) => `The task “${asked}” was made`,
  comment: () => 'A comment was left on its task',
  notice: () => 'A message was sent to the person',
}
/** In a list, after the word that says that they were seen. */
const NAME: Record<Action, string> = {
  draft: 'its pull request',
  ready: 'that it is ready',
  merge: 'its merge',
  release: 'its release',
  flag: 'its flag',
  card: 'its card',
  task: 'its next task',
  comment: 'the comment on its task',
  notice: 'the message',
}

/** What was seen, in words. Not seen and not known yet are two different things. */
export function seenWords({ result, where, found, reason }: ActionSeen): string {
  const why = reason ? `, because ${reason}` : ''
  if (result === 'seen') return `Seen${where ? ` ${where}` : ''}`
  if (result === 'different') return `Seen${where ? ` ${where}` : ''}: ${found}`
  if (result === 'not seen') return `Not seen${why}`
  return `Not known yet${why}`
}

/** For whoever ran the command. What was as it was asked needs no line. */
export const unusual = (seen: ActionSeen | undefined) =>
  seen && seen.result !== 'seen' ? [`${seenWords(seen)}.`] : []

/** The action with what was seen after it. */
export const seenLine = (seen: ActionSeen) => `${DID[seen.action](seen.asked)}. ${seenWords(seen)}.`

/** What a report says of one change. What was as it should takes one line. */
export function seenLines(all: readonly ActionSeen[] | undefined): string[] {
  const good = (all ?? []).filter(({ result }) => result === 'seen')
  return [
    ...(good.length
      ? [`Seen afterwards: ${good.map(({ action }) => NAME[action]).join(', ')}.`]
      : []),
    ...(all ?? []).filter(({ result }) => result !== 'seen').map(seenLine),
  ]
}

/** Where the result was not what was asked, among several runs. */
export const differences = (
  runs: readonly { id?: string; slug: string; seen?: RunState['seen'] | undefined }[],
) =>
  runs.flatMap(({ id: run, slug, seen = [] }) =>
    seen.flatMap((one) => (one.result === 'different' ? [{ run, slug, seen: one }] : [])),
  )

/** What goes first in a report, because somebody has to look at it. */
export const differenceLines = (runs: Parameters<typeof differences>[0]): string[] => {
  const found = differences(runs)
  return found.length
    ? ['Not as it was asked:', ...found.map(({ slug, seen }) => `- ${slug}: ${seenLine(seen)}`)]
    : []
}
