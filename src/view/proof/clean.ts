// What a proof leaves out (#685). Somebody else reads it, so nothing of it says how this machine is,
// who works on it or what its network has. Each kind is counted, because a gap that nobody names looks
// like nothing was there.
import { homedir, hostname, tmpdir, userInfo } from 'node:os'
import { git } from '../../shared/git.js'
import { withoutSecrets } from '../../shared/secrets.js'
import { projectsRoot, storeRoot } from '../../state/location.js'
import type { Proof } from './report.js'

type Left = Proof['left']
type Kind = 'paths' | 'names' | 'addresses'

const WORDS: Record<Kind, string> = {
  paths: '[a path of this machine]',
  names: "[a person's name]",
  addresses: '[an address]',
}

/** What this machine and this person are called. */
export interface Own {
  /** Folders of the change. What is inside them keeps its name from there on. */
  folders: string[]
  /** Any other folder of this person. */
  places: string[]
  names: string[]
}

const quoted = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '')
/** Longer first, so that a full name goes before the names that are in it. */
const longest = (texts: readonly string[]) =>
  [...new Set(texts)].filter(Boolean).sort((a, b) => b.length - a.length)

function setting(root: string, key: string): string {
  try {
    return git(root, ['config', key])
  } catch {
    return ''
  }
}

/** A name such as `node` or `runner` is of an account that nobody has, and an ordinary word. */
function accountName(name: string, email: string): string[] {
  let account = ''
  try {
    account = userInfo().username
  } catch {
    // An account without an entry in the system has no name to leave out.
  }
  const known = plain(`${name} ${email}`).toLowerCase()
  return account.length > 2 && known.includes(account.toLowerCase()) ? [account] : []
}

/** What says who and where: the folders, the names and the email of this computer. */
export function ownNames(root: string, worktree: string | null, env: NodeJS.ProcessEnv): Own {
  const name = setting(root, 'user.name')
  const email = setting(root, 'user.email')
  const parts = name.split(/\s+/).filter((part) => part.length > 2)
  const host = hostname().replace(/\.(?:local|lan|home)$/, '')
  return {
    folders: longest([root, worktree ?? '']),
    places: longest([env.HOME || homedir(), tmpdir(), storeRoot(env), projectsRoot(env)]),
    names: longest(
      [name, email, ...parts, ...accountName(name, email), host].flatMap((one) => [
        one,
        plain(one),
      ]),
    ),
  }
}

const REST = '[^\\s"\'`<>|;,)\\]}]*'
/** What comes after a folder's own name when the name goes on, as in orders.old. */
const LONGER = '(?![\\w-]|\\.\\w)'
/** The start of a path, also right after a flag such as -I. src/tmp/a.js is a path of the project. */
const START = `(?:(?<![\\w.-])|(?<=(?:^|[\\s"'=])-\\w))`
/** A route of an app, such as /home or /media/1.png, is not a folder of a machine. */
const PATHS = new RegExp(
  [
    `file://${REST}`,
    `/(?:Users|Volumes)/${REST}`,
    `${START}/(?:private|tmp|mnt|root|var/folders|var/tmp|home/[\\w.-]+)/${REST}`,
    `~/${REST}`,
    `[A-Za-z]:\\\\[\\w. -]+\\\\${REST}`,
  ].join('|'),
  'g',
)
const EMAIL = /[\w.+-]+@(?:[\w-]+\.)+[A-Za-z]{2,}(?![\w-])/g
const OCTET = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)'
const ADDRESSES = new RegExp(
  [
    `\\b[a-z][a-z0-9+.-]*://${REST}`,
    `\\bgit@[\\w.-]+:${REST}`,
    `(?<![\\w.])${OCTET}(?:\\.${OCTET}){3}(?::\\d+)?(?![\\w.])`,
    '\\blocalhost:\\d+',
    `\\b(?:[\\w-]+\\.)+(?:internal|intranet|corp|lan|ts\\.net)\\b(?::\\d+)?`,
    // With a digit somewhere, because fade::bed is a name of C++.
    '(?<![\\w:])(?=[\\da-f:]*\\d)(?:[\\da-f]{1,4}:)+(?::[\\da-f]{1,4})+(?![\\w:])',
  ].join('|'),
  'gi',
)

/** These say what something is, and a name inside them is no name. */
const KEPT = new Set([
  ...['wl', 'written', 'recorded', 'run', 'slug', 'kind', 'commit', 'tree', 'before', 'after'],
  ...['checkedAt', 'merged'],
  ...['state', 'status', 'step', 'reader', 'at', 'helped', 'limit'],
])

/**
 * Takes those out of each text and counts them. Use one for a whole proof, because the counts are
 * part of it.
 */
export function cleaner(own: Own, env: NodeJS.ProcessEnv) {
  const left = { paths: 0, names: 0, addresses: 0, secrets: 0 }
  const instead = (kind: Kind) => () => {
    left[kind] += 1
    return WORDS[kind]
  }
  const edge = '[\\p{L}\\p{N}_]'
  const names = own.names.length
    ? new RegExp(`(?<!${edge})(?:${own.names.map(quoted).join('|')})(?!${edge})`, 'gu')
    : null
  const text = (given: string): string => {
    let clean = withoutSecrets(given, env)
    left.secrets += clean.split('<hidden>').length - given.split('<hidden>').length
    // Before the paths, or the folder of the change would be one of them.
    for (const folder of own.folders)
      clean = clean.replace(new RegExp(`${quoted(folder)}(/|${LONGER})`, 'g'), (_, slash) => {
        left.paths += 1
        return slash ? '' : '[the project]'
      })
    clean = clean.replace(EMAIL, (found) => (/^git@/i.test(found) ? found : instead('names')()))
    for (const place of own.places)
      clean = clean.replace(
        new RegExp(`${quoted(place)}(?:/${REST}|${LONGER})`, 'g'),
        instead('paths'),
      )
    clean = clean.replace(PATHS, instead('paths')).replace(ADDRESSES, instead('addresses'))
    return names ? clean.replace(names, instead('names')) : clean
  }
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return text(value)
    if (Array.isArray(value)) return value.map(walk)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        KEPT.has(key) && typeof inner === 'string' ? inner : walk(inner),
      ]),
    )
  }
  return { left, text, walk: <T>(value: T): T => walk(value) as T }
}

const many = (value: number, one: string, more: string) => `${value} ${value === 1 ? one : more}`

/** One line for a terminal and for the page. Null when nothing was left out. */
export function leftLine({ paths, names, addresses, secrets, outputs }: Left): string | null {
  const parts = [
    ...(paths ? [many(paths, 'path of this machine', 'paths of this machine')] : []),
    ...(names ? [many(names, 'name of a person', 'names of people')] : []),
    ...(addresses ? [many(addresses, 'address of the network', 'addresses of the network')] : []),
    ...(secrets ? [many(secrets, 'secret value', 'secret values')] : []),
    ...(outputs ? [`what ${many(outputs, 'check', 'checks')} printed`] : []),
  ]
  return parts.length ? `Left out: ${parts.join(', ')}.` : null
}
