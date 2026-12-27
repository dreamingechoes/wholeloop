// Lets a client edit the folder that holds the person's specs and build checkouts (#463). The
// client's settings belong to the person: one insertion is all that wl adds, it checks the result
// before writing, and it remembers the insertion so that uninstalling takes out exactly that.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { detectSession } from '../agent/session.js'
import { worktreesOn } from '../check/chosen.js'
import { readConfig, workspaceSetting } from '../check/config.js'
import { HEADLESS } from '../policy/policy.js'
import type { Io } from '../shared/io.js'
import { projectsRoot, realPath } from '../state/location.js'
import type { AdapterContext, ClientAdapter } from './adapter.js'
import { adapterContext } from './context.js'

/** What wl added to a client's settings, kept with the record of the installation. */
export interface AccessRecord {
  file: string
  folder: string
  text: string
  /** The file did not exist before. */
  created?: true
}

export type AccessResult = { folder: string; file: string } & (
  | { status: 'added'; entry: string; record: AccessRecord }
  | { status: 'already there' }
  | { status: 'not changed'; lines: string[] }
)

const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null)

/** Whether work of this repository, or of any other when there is none, uses the person's folder. */
export function usesOwnFolder(root: string | null): boolean {
  if (workspaceSetting(root) === 'repository') return false
  try {
    return !root || worktreesOn(readConfig(root))
  } catch {
    return true
  }
}

/** Where the client allows the folder, or null when no settings file does. */
export function allowedIn(adapter: ClientAdapter, context: AdapterContext): string | null {
  const access = adapter.folderAccess
  if (!access) return null
  const folder = realPath(projectsRoot(context.env))
  // The person may have allowed it in the repository's own client settings, which wl never edits.
  const project = context.root
    ? (adapter.settingsFiles?.('project', context) ?? [adapter.settingsFile('project', context)])
    : []
  return (
    [...access.files(context), ...project].find((file) =>
      access.allows(read(file) ?? '', folder, context),
    ) ?? null
  )
}

interface FolderChange {
  folder: string
  file: string
  before: string | null
  change: { at: number; text: string }
  after: string
}

/** The entry that would let the client edit the folder, or the file that wl cannot change safely. */
export function folderChange(
  adapter: ClientAdapter,
  context: AdapterContext,
): FolderChange | { folder: string; file: string } | null {
  const access = adapter.folderAccess
  if (!access) return null
  const folder = realPath(projectsRoot(context.env))
  const files = access.files(context)
  const file = files.find((path) => existsSync(path)) ?? files[0]
  if (!file) return null
  const before = read(file)
  // A client reads an empty settings file as no settings, and an entry needs somewhere to go.
  const text = before?.trim() ? before : ''
  const start = text || /\.jsonc?$/.test(file) ? text || '{}\n' : ''
  const change = before !== null && !text ? null : access.insertion(start, folder)
  const after = change && start.slice(0, change.at) + change.text + start.slice(change.at)
  return change && after && access.allows(after, folder, context)
    ? { folder, file, before, change, after }
    : { folder, file }
}

/**
 * Let a client edit the folder of `wl`. Null when the client needs no permission. When its settings
 * cannot be changed safely, it gives the lines to add by hand and writes nothing.
 */
export function allowFolder(adapter: ClientAdapter, context: AdapterContext): AccessResult | null {
  const access = adapter.folderAccess
  if (!access) return null
  const allowed = allowedIn(adapter, context)
  if (allowed)
    return { status: 'already there', folder: realPath(projectsRoot(context.env)), file: allowed }
  const planned = folderChange(adapter, context)
  if (!planned) return null
  const { folder, file } = planned
  if (!('change' in planned))
    return { status: 'not changed', folder, file, lines: access.lines(folder) }
  const { before, change, after } = planned
  try {
    mkdirSync(dirname(file), { recursive: true })
    // Written through a link and with the mode it has: the file may live in a dotfiles repository.
    writeFileSync(file, after)
  } catch {
    return { status: 'not changed', folder, file, lines: access.lines(folder) }
  }
  return {
    status: 'added',
    folder,
    file,
    entry: change.text.replace(/^[\s,]+|[\s,]+$/g, ''),
    record: {
      file,
      folder,
      text: before === null ? after : change.text,
      ...(before === null ? { created: true as const } : {}),
    },
  }
}

/** Takes back what wl added. The file stays as it is when that text is no longer there once. */
export function withdrawFolder({ file, text, created }: AccessRecord): 'removed' | 'kept' {
  const now = read(file)
  if (now === null) return 'removed'
  const at = now.indexOf(text)
  if (at < 0 || now.indexOf(text, at + 1) >= 0) return 'kept'
  if (created && now === text) rmSync(file)
  else if (created) return 'kept'
  else writeFileSync(file, now.slice(0, at) + now.slice(at + text.length))
  return 'removed'
}

/** Said when work starts in a client that would ask before every edit in the folder. */
export function noticeAccess(io: Io, root: string): void {
  if (io.env[HEADLESS] || !usesOwnFolder(root)) return
  const id = detectSession(io.env)?.client
  const adapter = id && Object.hasOwn(ADAPTERS, id) ? ADAPTERS[id] : undefined
  if (!adapter?.folderAccess || allowedIn(adapter, adapterContext(io))) return
  io.err(
    `${adapter.label} is not allowed to edit ${realPath(projectsRoot(io.env))} yet, so it will ask or refuse. The person can allow it with wl install ${adapter.id}, then restart it.`,
  )
}
