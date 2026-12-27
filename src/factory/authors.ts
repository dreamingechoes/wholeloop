// Whose tasks wl starts with nobody there (#706). The text of a task says what is built, and a criterion
// of it can be a command, so being in the queue is not enough. A label is not either: on most hosts the
// author can change the text after somebody added it.
import { createHash } from 'node:crypto'
import { readProjectConfig, readSharedConfig } from '../check/config.js'
import { settingIn } from '../check/settings.js'
import { hostFor } from '../hosts/index.js'
import type { Policy } from '../policy/policy.js'
import { CliError, EXIT } from '../shared/errors.js'
import { andList } from '../shared/text.js'
import { readRepositoryState, readUserConfig, writeRepositoryState } from '../state/store.js'
import type { Queued } from './order.js'

const KEY = 'queue-authors'
export const WRITERS = 'writers'
const ANYONE = 'anyone'

export interface Asking {
  root: string
  store: string
  env: NodeJS.ProcessEnv
  /** What the host said in this pass, so that it is asked once for each account and each task. */
  authors?: Said
}
interface Said {
  /** Null when it did not say. */
  writes: Map<string, boolean | null>
  issues: Map<string, number | null>
  opened: Map<number, { author?: string; unread?: true }>
}
const saidIn = (asking: Asking): Said => {
  asking.authors ??= { writes: new Map(), issues: new Map(), opened: new Map() }
  return asking.authors
}
/** What was said already, or the answer of now. */
function once<K, V>(known: Map<K, V>, key: K, ask: () => V): V {
  const before = known.get(key)
  if (before !== undefined) return before
  const now = ask()
  known.set(key, now)
  return now
}

/** What the repository asks of everybody, and what this person adds. They can only make it stricter. */
export function chosenAuthors(root: string, store: string): string[] {
  const own = { ...readUserConfig(store), ...readProjectConfig(root) }
  return [readSharedConfig(root), own].flatMap((layer) => {
    const value = settingIn(layer, KEY)
    return value === undefined ? [] : [String(value)]
  })
}

/** Whether a queue is read with the command line of the code host, which can say who writes there. */
export function readsCodeHost(root: string, env: NodeJS.ProcessEnv, source: string): boolean {
  const { cli } = hostFor(root, env)
  return new RegExp(`(?:^|[^\\w./-])${cli}(?=\\s)`).test(source)
}

const MEANS = [
  `  ${WRITERS}   the accounts that can write to the repository, when its code host has the tasks`,
  '  <names>   those accounts, separated by commas, as the queue names them',
  `  ${ANYONE}    every task of the queue`,
]

/** Before a policy is given for a queue whose authors nobody could know. */
export function requireAuthors(
  { root, store, env }: Asking,
  source: string,
  next = `run wl config set ${KEY} <${WRITERS}|names|${ANYONE}>, and grant the policy again.`,
): void {
  if (chosenAuthors(root, store).length || readsCodeHost(root, env, source)) return
  throw new CliError(
    [
      'Your queue is not the one of the code host, so wl cannot know whose tasks count. Nothing was granted.',
      `${KEY} is one of:`,
      ...MEANS,
    ].join('\n'),
    EXIT.refused,
    next,
  )
}

const wordsOf = (rule: string) =>
  rule === WRITERS
    ? 'who can write to the repository'
    : rule === ANYONE
      ? 'anybody'
      : andList(rule.split(','))

/** What the person reads of it before they give a policy, and later. */
export const authorsLine = ({ queue, authors }: Pick<Policy, 'queue' | 'authors'>): string[] =>
  queue
    ? [
        `Tasks that it starts: those of ${[...new Set(authors ?? [WRITERS])].map(wordsOf).join(', and only of ')}.`,
      ]
    : []

const accountsOf = (rule: string) => rule.split(',').map((name) => name.trim().toLowerCase())

export type Trust =
  | { is: 'trusted' }
  /** `elsewhere` is about every task of the queue, and not about this one. */
  | {
      is: 'stranger'
      why: string
      elsewhere?: true
      /** Only because the policy is of before the setting, so work that it began goes on. */
      before?: true
    }
  /** The host did not say it, so the next pass asks again. */
  | { is: 'unknown'; why: string }

const TRUSTED: Trust = { is: 'trusted' }

const writes = (asking: Asking, author: string, url: string): boolean | null =>
  once(saidIn(asking).writes, author, () => {
    try {
      return hostFor(asking.root, asking.env).canWrite(author, url)
    } catch {
      // Without an answer nobody is trusted, and nobody is refused for good.
      return null
    }
  })

/** Who opened a task: its queue says so, or the code host that has it. */
function authorOf(
  asking: Asking,
  item: Queued,
  issue: number | null,
): { author?: string; unread?: true } {
  if (item.author || issue === null) return { author: item.author }
  return once(saidIn(asking).opened, issue, () => {
    const found = hostFor(asking.root, asking.env).readIssue(issue)
    return 'problem' in found ? { unread: true } : { author: found.issue.author }
  })
}

function judge(asking: Asking, item: Queued, rule: string): Trust {
  if (rule === ANYONE) return TRUSTED
  const issue = item.url
    ? once(saidIn(asking).issues, item.url, () =>
        hostFor(asking.root, asking.env).issueNumber(item),
      )
    : null
  const { author, unread } = authorOf(asking, item, issue)
  if (unread) return { is: 'unknown', why: 'the code host did not say who opened it' }
  if (rule === WRITERS && issue === null)
    return {
      ...{ is: 'stranger', elsewhere: true },
      why: `${author ? `opened by ${author}` : 'nobody says who opened it'}, and only a task of the code host can say who writes to this repository`,
    }
  if (!author) return { is: 'stranger', why: 'its queue does not say who opened it' }
  if (rule !== WRITERS)
    return accountsOf(rule).includes(author.toLowerCase())
      ? TRUSTED
      : { is: 'stranger', why: `opened by ${author}, who is not in ${KEY}` }
  const can = writes(asking, author, item.url)
  if (can === null)
    return {
      is: 'unknown',
      why: `opened by ${author}, and the code host did not say whether that account can write to this repository`,
    }
  return can
    ? TRUSTED
    : { is: 'stranger', why: `opened by ${author}, who cannot write to this repository` }
}

/** Whether nobody has to read this task before wl works on it. */
export function trustOf(
  asking: Asking,
  item: Queued,
  /** The policy that would start it. It keeps the authors that the person read when they gave it. */
  grant?: Pick<Policy, 'authors'>,
): Trust {
  if (isAccepted(asking, item)) return TRUSTED
  const chosen = chosenAuthors(asking.root, asking.store)
  const now = grant || chosen.length ? chosen : [WRITERS]
  const first = (rules: readonly string[]) =>
    rules.map((rule) => judge(asking, item, rule)).find(({ is }) => is !== 'trusted')
  const refused = first(now)
  if (refused || !grant) return refused ?? TRUSTED
  const granted = first(grant.authors ?? [WRITERS])
  if (granted?.is !== 'stranger' || !(granted.elsewhere || chosen.length)) return granted ?? TRUSTED
  return {
    ...granted,
    elsewhere: true,
    ...(grant.authors ? {} : { before: true }),
    // The setting lets it in, and the person has not given a policy with that yet.
    ...(chosen.length
      ? {
          why: `${granted.why}. The policy was given before ${KEY} was ${chosen.join(' and ')}`,
        }
      : {}),
  }
}

const STATE = 'accepted'
interface Accepted {
  id: string
  title: string
  text: string
  at: string
}
/** A task without a page has only its id. */
const nameOf = ({ id, url }: Pick<Queued, 'id' | 'url'>) => url || id

/** What identifies the text of a task, so that accepting it does not accept the next one. */
export const textOf = ({ title, body }: Pick<Queued, 'title' | 'body'>) =>
  createHash('sha256')
    .update(JSON.stringify([title.trim(), body]))
    .digest('hex')
const acceptedIn = ({ root, store }: Pick<Asking, 'root' | 'store'>) =>
  (readRepositoryState(store, STATE, root) ?? {}) as Record<string, Accepted>

/** Somebody read exactly this text. With another one, the task waits again. */
export const isAccepted = (place: Pick<Asking, 'root' | 'store'>, item: Queued): boolean =>
  acceptedIn(place)[nameOf(item)]?.text === textOf(item)

/** Trust this text of this task from now on. The person read it first. */
export function acceptText({ root, store }: Pick<Asking, 'root' | 'store'>, item: Queued): void {
  const { id, title } = item
  writeRepositoryState(store, STATE, root, {
    ...acceptedIn({ root, store }),
    [nameOf(item)]: { id, title, text: textOf(item), at: new Date().toISOString() },
  })
}
