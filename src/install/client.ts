// Putting the skills into one client, and reading whether they are there. wl install, wl setup and
// wl doctor share it, so that what one of them writes is what the others look for (#483).

import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { findOnPath } from '../shared/path-command.js'
import { VERSION } from '../version.js'
import {
  type AccessResult,
  allowedIn,
  allowFolder,
  folderChange,
  usesOwnFolder,
  withdrawFolder,
} from './access.js'
import type { AdapterContext, ClientAdapter, Scope } from './adapter.js'
import {
  type InstallRecord,
  type InstallResult,
  installFiles,
  onDisk,
  readRecord,
  recordAccess,
  retiredFiles,
  sha256,
} from './files.js'
import { SKILLS, skillFiles } from './skills.js'

/** "a", "a and b", "a, b and c". */
export const englishList = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? '')

interface SkillsState {
  dir: string
  record: InstallRecord
  edited: string[]
  missing: string[]
  /** Another version of wl installed them. */
  older: boolean
  /** The version alone misses skills that changed without a new one, as in a linked clone (#49). */
  changed: boolean
}

/** What is installed in a client and what somebody changed there, or null when nothing is. */
export function skillsState(
  adapter: ClientAdapter,
  scope: Scope,
  ctx: AdapterContext,
): SkillsState | null {
  const dir = adapter.skillsDir(scope, ctx)
  const record = readRecord(dir)
  if (!record) return null
  const recorded = new Map(record.files.map((file) => [file.path, file.sha256]))
  const present = record.files.filter((file) => existsSync(join(dir, file.path)))
  const files = skillFiles()
  return {
    dir,
    record,
    edited: present
      .filter((file) => sha256(readFileSync(join(dir, file.path), 'utf8')) !== file.sha256)
      .map(({ path }) => path),
    missing: record.files.filter((file) => !present.includes(file)).map(({ path }) => path),
    older: record.version !== VERSION,
    changed:
      Object.entries(files).some(([path, content]) => recorded.get(path) !== sha256(content)) ||
      onDisk(dir, retiredFiles(record, files)).same.length > 0,
  }
}

/** The settings file that lets the client run wl without asking, or undefined when none does. */
export function ruleFile(
  adapter: ClientAdapter,
  scope: Scope,
  ctx: AdapterContext,
  preferred = adapter.settingsFile(scope, ctx),
): string | undefined {
  const files = new Set([preferred, ...(adapter.settingsFiles?.(scope, ctx) ?? [])])
  return [...files].find((file) => {
    try {
      return (
        statSync(file, { throwIfNoEntry: false })?.isFile() &&
        adapter.hasRule(readFileSync(file, 'utf8'))
      )
    } catch {
      return false
    }
  })
}

/** The settings file that an installation would change, when it can: its lines are printed if not. */
function folderFile(adapter: ClientAdapter, ctx: AdapterContext): string | null {
  if (!usesOwnFolder(null) || allowedIn(adapter, ctx)) return null
  const planned = folderChange(adapter, ctx)
  return planned && 'change' in planned ? planned.file : null
}

/** Whether installing would change nothing: these skills are there and the folder is allowed. */
export function clientReady(adapter: ClientAdapter, ctx: AdapterContext): boolean {
  const current = (['user', 'project'] as const).some((scope) => {
    const state = (scope === 'user' || ctx.root) && skillsState(adapter, scope, ctx)
    return state && !state.missing.length && !state.older && !state.changed
  })
  return current && !folderFile(adapter, ctx)
}

/** What installing for the person writes, before it does. */
export function clientFiles(adapter: ClientAdapter, ctx: AdapterContext): string[] {
  const settings = folderFile(adapter, ctx)
  return [adapter.skillsDir('user', ctx), ...(settings ? [settings] : [])]
}

export interface Installed {
  dir: string
  scope: Scope
  result: InstallResult
  settings: string
  rule: string | undefined
  access: AccessResult | null
}

/** Adds the entry for the person's folder, replacing one that wl added for another place. */
function openAccess(dir: string, adapter: ClientAdapter, ctx: AdapterContext): AccessResult | null {
  if (!usesOwnFolder(null)) return null
  const earlier = readRecord(dir)?.access
  if (earlier && !allowedIn(adapter, ctx)) withdrawFolder(earlier)
  const access = allowFolder(adapter, ctx)
  if (access?.status === 'added') recordAccess(dir, access.record)
  return access
}

/**
 * Write the skills and what the client needs to use them. Files that `wl` did not write are never
 * replaced: then it writes nothing.
 */
export function installClient(
  adapter: ClientAdapter,
  scope: Scope,
  ctx: AdapterContext,
): Installed {
  const dir = adapter.skillsDir(scope, ctx)
  const result = installFiles(dir, adapter.id, VERSION, skillFiles())
  const refused = result.status === 'refused'
  const settings = adapter.settingsFile(scope, ctx)
  return {
    dir,
    scope,
    result,
    settings,
    rule: refused ? undefined : ruleFile(adapter, scope, ctx, settings),
    access: refused ? null : openAccess(dir, adapter, ctx),
  }
}

/** Which files were in the way. */
export const refusedText = ({ dir, result }: Installed) =>
  `Not installed: these files exist and were not written by wholeloop:\n${result.foreign
    .map((path) => `  ${join(dir, path)}`)
    .join('\n')}`

function accessLines(adapter: ClientAdapter, access: AccessResult): string[] {
  if (access.status === 'already there')
    return [`${adapter.label} can already edit ${access.folder}, as ${access.file} says.`]
  if (access.status === 'added')
    return [
      `Allowed ${adapter.label} to edit ${access.folder}, where the specs and build checkouts live. Added to ${access.file}:`,
      `  ${access.entry}`,
    ]
  return [
    `${access.file} could not be changed safely, so it was left alone. To let ${adapter.label} edit ${access.folder}, add:`,
    ...access.lines.map((line) => `  ${line}`),
  ]
}

/** What the person reads after an installation, with what is still theirs to do. */
export function installedLines(
  adapter: ClientAdapter,
  { dir, scope, result, settings, rule, access }: Installed,
  ctx: AdapterContext,
  command: string,
): string[] {
  const names = englishList(Object.keys(SKILLS).sort())
  return [
    result.status === 'already installed'
      ? `Already installed: ${names} for ${adapter.label} (${scope} scope).`
      : `Installed ${names} for ${adapter.label} (${scope} scope).`,
    ...(adapter.experimental
      ? [`${adapter.label} is experimental here: any new version of wl can change how it works.`]
      : []),
    ...result.removed.map(
      (path) => `Removed ${join(dir, path)}, which this version no longer brings.`,
    ),
    ...result.kept.map((path) => `Kept your edited ${join(dir, path)}.`),
    // The same test as wl doctor, so the two never disagree about whether the rule is there.
    ...(rule
      ? [`The rule that lets them run wl is already in ${rule}.`]
      : [
          `To let them run wl without asking each time, add this rule to ${settings}:`,
          `  ${adapter.ruleSnippet}`,
        ]),
    ...(access ? accessLines(adapter, access) : []),
    `Restart ${adapter.label}, then try: ${command}`,
    // Uncommitted skills would block wl build start and could end up inside a feature commit.
    ...(scope === 'project' && ctx.root
      ? [
          `Commit ${relative(ctx.root, dir)} so your team gets the skills, and keep ${relative(ctx.root, settings)} out of git.`,
        ]
      : []),
    ...(findOnPath('wl', ctx.env)
      ? []
      : [
          'Warning: wl is not on your PATH. Run npm install -g wholeloop (or npm link in a clone).',
        ]),
    ...(adapter.installNotes ?? []),
  ]
}
