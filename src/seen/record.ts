// Keeps what was seen after each action of a run (#690).
import type { ChangeView, CodeHost } from '../hosts/types.js'
import { readIntake } from '../state/intake.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import type { Action, ActionSeen, ActionSeenRecord } from './words.js'

const HOST = 'on the code host'
const ANSWER_MS = 20_000
/** The run that an action belongs to. */
interface Of {
  root: string
  store: string
  run: string
}

/** Add what was seen to the log of its run. */
export const record = ({ root, store, run }: Of, seen: ActionSeen) =>
  appendEvent(store, run, root, { type: 'factory.seen', seen })

/** What was seen after an action, or undefined. */
export const lastSeen = (run: Pick<RunState, 'seen'>, action: Action) =>
  run.seen?.find((one) => one.action === action)

/** From when a difference counts. The person who starts the factory again knows of the ones before. */
export const countsFrom = (store: string, root: string) => readIntake(store, root).after ?? ''

/**
 * Whether an action ended in another way than it was asked, so that what comes after it waits for
 * the person.
 */
export const holdsBack = (
  run: Pick<RunState, 'seen'>,
  actions: readonly Action[],
  since: string,
): ActionSeenRecord | undefined =>
  run.seen?.find(
    ({ action, result, at }) => result === 'different' && at > since && actions.includes(action),
  )

type Pull = Partial<Pick<ChangeView, 'state' | 'isDraft' | 'headRefOid'>>
type Asked = { action: 'draft' | 'ready'; draft: boolean; head?: string | undefined }

/** What the host shows of a pull request, against what was asked of it. */
export function judgePull(pull: Pull, { action, draft, head }: Asked): ActionSeen {
  const found =
    pull.state === 'CLOSED'
      ? 'it is closed'
      : head && pull.headRefOid && pull.headRefOid !== head
        ? `it shows the commit ${pull.headRefOid.slice(0, 7)}, and not ${head.slice(0, 7)}`
        : // Somebody who merged it meanwhile had what was asked.
          pull.state !== 'MERGED' && pull.isDraft !== undefined && pull.isDraft !== draft
          ? pull.isDraft
            ? 'it is a draft'
            : 'it is ready for review'
          : undefined
  return {
    ...{ action, asked: draft ? 'as a draft' : 'ready for review', where: HOST },
    ...(found ? { result: 'different', found } : { result: 'seen' }),
  }
}

/** A host can take a moment to show what it was asked for, so only the next reading is believed. */
const notYet = ({ action, asked, found }: ActionSeen): ActionSeen => ({
  ...{ action, asked, result: 'not known' },
  reason: found ? `the code host had not caught up: ${found}` : 'the code host did not answer',
})

/** Looks at a pull request right after wl asked for something. Its record says what was seen. */
export function lookAtPull(of: Of, host: CodeHost, url: string, asked: Asked): ActionSeen {
  let seen: ActionSeen
  try {
    seen = judgePull(host.view(url, ['state', 'isDraft', 'headRefOid'], ANSWER_MS), asked)
  } catch {
    seen = notYet({ ...judgePull({}, asked), result: 'not known' })
  }
  if (seen.result === 'different') seen = notYet(seen)
  record(of, seen)
  return seen
}

/** The answer of the host was lost, so it may have done it. */
export const lostAnswer = (
  of: Of,
  { action, asked }: Pick<ActionSeen, 'action' | 'asked'>,
  reason = 'the code host did not answer',
) => record(of, { action, asked, result: 'not known', reason })

/** Settles what was not known with a reading that was made anyway. */
export function settlePull(of: Of, run: RunState, pull: Pull & { headRefOid: string }) {
  const ready = lastSeen(run, 'ready')
  const draft = lastSeen(run, 'draft')
  if (ready?.result === 'not known')
    record(of, judgePull(pull, { action: 'ready', draft: false, head: run.pr?.head }))
  else if (draft?.result === 'not known') {
    // A person can mark it ready in between, and that is not what was asked before.
    const known = ready || run.ready ? { state: pull.state, headRefOid: pull.headRefOid } : pull
    record(
      of,
      judgePull(known as Pull, {
        ...{ action: 'draft', head: run.pr?.head },
        draft: draft.asked === 'as a draft',
      }),
    )
  }
}

/** What the host had after a merge or a release. With `found`, it was something else. */
export const onHost = (action: 'merge' | 'release', asked: string, found?: string): ActionSeen => ({
  ...{ action, asked, where: HOST },
  ...(found ? { result: 'different', found } : { result: 'seen' }),
})

/** What the flag had after a change of exposure. */
export const flagSeen = (
  percent: number,
  seen: Pick<ActionSeen, 'result' | 'found' | 'reason'>,
): ActionSeen => ({
  ...{ action: 'flag', asked: `${percent}%` },
  ...(seen.reason ? {} : { where: 'in the flag' }),
  ...seen,
})

/** Nothing can look at these, and a reader should not take the end of a command for more. */
export const notLookedAt = (
  action: 'comment' | 'notice',
  asked: string,
  ended: boolean,
): ActionSeen =>
  ended
    ? {
        ...{ action, asked, result: 'not seen' },
        reason:
          action === 'comment'
            ? 'nothing reads the comments of a task'
            : 'nothing reads the messages of a person',
      }
    : { ...{ action, asked, result: 'not known' }, reason: 'its command did not end well' }
