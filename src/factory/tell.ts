// A person can forget about the factory, and hears from it only when there is something to do or to know
// (#550). Each cause is told once, by the command that is already bound for parked runs. What the
// message says is also in wl status and wl factory report, because nobody has to bind a command.

import type { GoalStop } from '../goal/intake.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import { beforeWalls, policyProblem, readPolicy, wallsText } from '../policy/policy.js'
import { unsent } from '../rollout/state.js'
import { count } from '../shared/count.js'
import type { Io } from '../shared/io.js'
import { withoutSecrets } from '../shared/secrets.js'
import { andList, oneLine } from '../shared/text.js'
import { readNotices, type StoredNotice, saveNotices } from '../state/notices.js'
import { readableRuns } from '../state/runs.js'
import { readRun } from '../state/store.js'
import { attentionOf } from '../status/attention.js'
import type { AwaitedMerge, Left } from './choose.js'
import { duration, openRuns, standing, takenByFactory } from './escalation.js'
import { isQuiet, NOTICE_KINDS, type NoticeKind } from './notice-rules.js'
import { type About, SENDS, sendAbout, sendParked, type Told } from './notify.js'
import type { Queued } from './order.js'
import { cause, spentSince } from './pass.js'
import type { Pause } from './pause.js'
import { factoryPreference } from './settings.js'

interface Place {
  root: string
  store: string
  io: Io
}
export type Notice = Pick<StoredNotice, 'key' | 'text' | 'next' | 'url'>
type Stored = StoredNotice['kind']
/** Only a kind that was looked at is here. An empty list says that its cause ended. */
export type Known = Partial<Record<Stored, Notice[]>>

const HOUR = 60 * 60_000
const iso = (at: number) => new Date(at).toISOString()

function chosenNotices({ root, store }: Pick<Place, 'root' | 'store'>): Set<NoticeKind> {
  const chosen = String(factoryPreference(root, store, 'notify-about')).split(',')
  return new Set(NOTICE_KINDS.filter((kind) => chosen.includes(kind)))
}

const personBinding = ({ root, store }: Pick<Place, 'root' | 'store'>) =>
  resolveBindings(root, store).find(
    ({ point, channel }) => point === 'notify.person' && channel === 'command',
  )

/** Who revoked it knows, and a policy that was granted for less than the notice needs none. */
export function policyNotices(
  { root, store }: Pick<Place, 'root' | 'store'>,
  now: number,
): Notice[] {
  const { policy, problem } = readPolicy(store, root)
  if (problem)
    return [
      {
        key: `policy unread ${problem}`,
        text: policyProblem(store, root) ?? '',
        next: 'see it with wl policy show, and give another one with wl policy grant.',
      },
    ]
  if (!policy || policy.revoked) return []
  const ends = Date.parse(policy.expiresAt)
  if (ends > now && beforeWalls(policy))
    return [
      {
        key: `walls ${policy.id}`,
        text: wallsText(policy),
        next: 'see both ways with wl policy grant --help.',
      },
    ]
  const next = 'wl policy extend --expires 7'
  if (ends <= now)
    return [
      {
        key: `ended ${policy.id} ${policy.expiresAt}`,
        text: `The policy ended at ${policy.expiresAt}, and the factory takes nothing new without one.`,
        next,
      },
    ]
  const before = Number(factoryPreference(root, store, 'notify-before')) * HOUR
  return ends - now < before && ends - Date.parse(policy.changedAt) > before
    ? [
        {
          key: `ends ${policy.id} ${policy.expiresAt}`,
          text: `The policy ends at ${policy.expiresAt}. The factory takes nothing new after that.`,
          next,
        },
      ]
    : []
}

/** A pause as a notice, with a key that is the same while it lasts, so it is told once. */
export const pauseNotices = (paused: Pause | undefined): Notice[] =>
  paused
    ? [
        {
          key: `${paused.kind} ${paused.client ?? ''} ${paused.since}`,
          text: `Nothing new since ${paused.since}: ${paused.message}`,
          next: paused.next,
        },
      ]
    : []

/** The pull requests that only the person can take further, and the tasks that wait for each one. */
export function reviewNotices(
  { root, store }: Pick<Place, 'root' | 'store'>,
  merges: readonly AwaitedMerge[],
): Notice[] {
  if (!chosenNotices({ root, store }).has('review')) return []
  const waiting = openRuns(store, root).flatMap((run) =>
    run.pr && attentionOf(run, () => readRun(store, run.id)).group === 'review' ? [run.pr.url] : [],
  )
  return [...new Set([...waiting, ...merges.map(({ url }) => url)])].map((url) => {
    const frees = merges.find((merge) => merge.url === url)?.frees ?? []
    return {
      key: url,
      text: `A pull request waits for you: ${url}.${frees.length ? ` Its merge lets ${andList(frees)} go on.` : ''}`,
      next: 'Review it, and merge it when it is right.',
      url,
    }
  })
}

/** The tasks that wait for somebody to read them, because of who opened them (#706). */
const authorNotices = (left: readonly Left[], policy: string): Notice[] => {
  const queue = left.find(({ author }) => author === 'queue')
  return [
    ...(queue
      ? [
          {
            key: `authors ${policy}`,
            text: `The factory takes no new task of this queue. Task ${queue.id}: ${queue.reason}.`,
            next: queue.next ?? '',
          },
        ]
      : []),
    ...left
      .filter(({ author }) => author === 'task')
      .map(({ id, title, reason, next = '' }) => ({
        key: `author ${id}`,
        text: `Left ${id} ${oneLine(title, 80)}: ${reason}.`,
        next,
      })),
  ]
}

/** The tasks that cannot be read, each one once. They come back by themselves when they can be. */
const unreadNotices = (queue: readonly Queued[]): Notice[] =>
  queue.flatMap(({ id, title, unread }) =>
    unread
      ? [
          {
            key: `unread ${id} ${unread}`,
            text: `Left ${id}${title ? ` ${oneLine(title, 80)}` : ''}: it cannot be read, because ${unread}.`,
            next: 'correct it where the queue reads it. The other tasks go on.',
          },
        ]
      : [],
  )

/** What stays in the queue until the person does something: a text of somebody else, or one that cannot be read. */
export const queueNotices = (left: readonly Left[], queue: readonly Queued[], policy = '') => [
  ...authorNotices(left, policy),
  ...unreadNotices(queue),
]

/** Why the factory starts nothing else for a goal, so that nobody waits for it (#606). */
export const goalNotices = (stops: readonly GoalStop[]): Notice[] =>
  stops.map(({ goal, key, text }) => ({
    key,
    text: `Goal ${goal}: ${text}`,
    next: `wl goal ${goal}`,
  }))

export const emptyNotice: Notice = {
  key: 'empty',
  text: 'There are no tasks left to take.',
  next: 'Add tasks to the queue. wl factory report has what was done.',
}

/** The start of the day, or of the week on its Monday, in the time of the machine. */
function periodStart(every: string, now: number) {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  if (every === 'week') date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return date.getTime()
}

const DONE = ['pr.merged', 'policy.integrated', 'policy.merged']

/** What the factory did from one moment to now, or nothing when there is nothing to tell. */
export function summaryNotice(
  { root, store }: Pick<Place, 'root' | 'store'>,
  since: string,
  now: number,
): Notice | undefined {
  const done: string[] = []
  const waits: string[] = []
  const decided: string[] = []
  const spent = { tokens: 0, seconds: 0 }
  for (const run of readableRuns(store, root).filter(takenByFactory)) {
    const events = readRun(store, run.id)
    const { stop, answer } = standing(run, events)
    const used = spentSince(store, run, Date.parse(since))
    spent.tokens += used.tokens
    spent.seconds += used.seconds
    const finished = events.some(
      (event) =>
        event.at >= since &&
        (DONE.includes(event.type) ||
          (event.type === 'headless.stopped' && event.stop.reason === 'endpoint')),
    )
    // A decision that the person changed is theirs, and they know it.
    for (const { point, at, evidence, replaced } of run.laterDecisions ?? [])
      if (point === 'learn' && at >= since && !replaced)
        decided.push(`${run.learned?.decision} for ${run.slug}. ${evidence}`)
    if (stop && !answer && !stop.resumes) waits.push(run.slug)
    else if (finished) done.push(run.slug)
  }
  const messages = readableRuns(store, root).flatMap(({ slug, rollout }) =>
    rollout?.steps.at(-1)?.policy
      ? unsent(rollout).map(({ audience }) => `${audience} (${slug})`)
      : [],
  )
  if (!done.length && !waits.length && !spent.seconds && !messages.length && !decided.length)
    return undefined
  const part = (names: string[], what: string) =>
    names.length ? [`${names.length} ${what} (${names.join(', ')})`] : []
  const parts = [...part(done, 'done'), ...part(waits, 'waiting for you')]
  return {
    key: `summary ${iso(now)}`,
    text: `Since ${since.slice(0, 16)}Z: ${parts.join(' and ') || 'nothing finished'}. ${duration(spent.seconds)} of work and ${count(spent.tokens)} output tokens.${messages.length ? ` Messages for you to send: ${messages.join(', ')}.` : ''}${decided.map((text) => ` Decided ${text}`).join('')}`,
    next: `wl factory report --since ${since}`,
  }
}

/** Several messages that waited for the morning, as one. */
const joined = (abouts: readonly About[]): About => ({
  slug: 'factory',
  kind: 'several',
  text: [
    `${abouts.length} things while it was quiet:`,
    ...abouts.map(
      ({ slug, text, next }) => `- ${slug === 'factory' ? '' : `${slug}: `}${text} Next: ${next}`,
    ),
  ].join('\n'),
  next: 'wl status',
})

interface Due {
  about: About
  at: string
  /** Before the command runs and after it. An interrupted message may have arrived, so it is not repeated. */
  mark(state: 'attempted' | 'sent' | 'failed'): void
}

/**
 * Send what is new. A failed message is tried again at later passes, three times in all. `parked` are
 * the stops that the person has not heard of, which their own logs remember.
 */
export async function tellNotices(
  { root, store, io }: Place,
  {
    now,
    retry,
    notes = [],
    known,
    parked = [],
  }: { now: number; retry: boolean; notes?: string[]; known: Known; parked?: readonly Told[] },
): Promise<void> {
  try {
    const chosen = chosenNotices({ root, store })
    const kept = readNotices(store, root)
    const looked = (kind: Stored) => (chosen.has(kind) ? known[kind] : [])
    // A summary is of its period, so it is not a cause that can end.
    const notices = kept.notices.filter(
      ({ kind, key }) =>
        chosen.has(kind) &&
        (kind === 'summary' || !looked(kind) || looked(kind)?.some((notice) => notice.key === key)),
    )
    for (const [kind, found] of Object.entries(known) as [Stored, Notice[]][])
      for (const notice of chosen.has(kind) ? found : [])
        if (!notices.some((own) => own.kind === kind && own.key === notice.key))
          notices.push({
            ...notice,
            text: withoutSecrets(notice.text, io.env),
            kind,
            at: iso(now),
            sends: 0,
          })
    let summary = kept.summary
    if (chosen.has('summary')) {
      const every = String(factoryPreference(root, store, 'notify-summary'))
      summary ??= iso(now)
      if (Date.parse(summary) < periodStart(every, now)) {
        const found = summaryNotice({ root, store }, summary, now)
        // Only the last one matters when the one before could not be sent.
        for (const old of notices.filter(({ kind }) => kind === 'summary'))
          notices.splice(notices.indexOf(old), 1)
        if (found) notices.push({ ...found, kind: 'summary', at: iso(now), sends: 0 })
        summary = iso(now)
      }
    }
    const save = () =>
      saveNotices(store, root, {
        notices,
        ...(summary && chosen.has('summary') ? { summary } : {}),
      })
    if (notices.length || kept.notices.length || summary !== kept.summary) save()
    const quiet = String(factoryPreference(root, store, 'notify-quiet'))
    const binding: Binding | undefined = personBinding({ root, store })
    if (!binding || isQuiet(quiet, now)) return
    const due: Due[] = [
      ...(chosen.has('parked') ? parked : []).map((told) => ({
        about: {
          slug: told.slug,
          kind: told.kind,
          text: told.message,
          next: told.next,
          url: told.url,
        },
        at: told.since,
        mark: sendParked(store, root, told),
      })),
      ...notices
        .filter(({ sends, state }) => !sends || (retry && state === 'failed' && sends < SENDS))
        .map((notice) => ({
          about: {
            ...{ slug: 'factory', kind: notice.kind, text: notice.text, next: notice.next },
            url: notice.url,
          },
          at: notice.at,
          mark(state: 'attempted' | 'sent' | 'failed') {
            notice.state = state
            if (state === 'attempted') notice.sends += 1
            save()
          },
        })),
    ]
    const waited = due.filter(({ at }) => isQuiet(quiet, Date.parse(at)))
    const together = waited.length > 1 ? waited : []
    const send = async (about: About, all: readonly Due[]) => {
      for (const { mark } of all) mark('attempted')
      const sent = await sendAbout(io, root, binding, about)
      for (const { mark } of all) mark(sent ? 'sent' : 'failed')
    }
    await Promise.all([
      ...(together.length ? [send(joined(together.map(({ about }) => about)), together)] : []),
      ...due.filter((one) => !together.includes(one)).map((one) => send(one.about, [one])),
    ])
  } catch (error) {
    // A message never stops the work. The next pass tries again.
    notes.push(`The person was not told: ${cause(error)}`)
  }
}
