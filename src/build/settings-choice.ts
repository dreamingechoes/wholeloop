// A person's pending settings are separate from the change. The choice pins the
// diff they saw and the exact local copy a build may use without committing it.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { CONFIG_PATH, type Config, configFile } from '../check/config.js'
import { requireReply } from '../person/heard.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git, uncommittedPaths } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent, readRun } from '../state/store.js'
import type { RunContext } from './context.js'

export type SettingsDecision = NonNullable<RunState['settingsDecision']>
type Choice = SettingsDecision['choice']
export const SETTINGS_CHOICES = ['commit', 'use', 'leave'] as const
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const content = (root: string) =>
  existsSync(configFile(root)) ? readFileSync(configFile(root), 'utf8') : null
export const settingsHash = (root: string) => hash(content(root))

function committedContent(root: string) {
  try {
    return git(root, ['show', `HEAD:${CONFIG_PATH}`])
  } catch {
    return null
  }
}

export function committedSettings(root: string): Config | null {
  const prior = committedContent(root)
  return prior === null ? null : (JSON.parse(prior) as Config)
}

export function chooseSettings(
  context: RunContext,
  io: Io,
  choice?: Choice,
): SettingsDecision | undefined {
  const { root, store, run } = context
  if (run.branch || !uncommittedPaths(root).includes(CONFIG_PATH)) {
    if (choice)
      throw new CliError(
        'There is no pending settings choice for this build.',
        EXIT.refused,
        `run wl build start ${run.slug}.`,
      )
    return run.settingsDecision
  }
  const current = content(root)
  const fingerprint = hash([committedContent(root), current])
  const events = readRun(store, run.id)
  const selected = run.settingsDecision
  if (selected?.hash === fingerprint && choice === undefined) return selected
  const requested = [...events].reverse().find((event) => event.type === 'build.settings-requested')
  if (!choice || requested?.hash !== fingerprint) {
    if (requested?.hash !== fingerprint)
      appendEvent(store, run.id, root, { type: 'build.settings-requested', hash: fingerprint })
    const diff = git(root, ['diff', '--no-ext-diff', 'HEAD', '--', CONFIG_PATH])
    throw new CliError(
      [
        `There are uncommitted settings in ${CONFIG_PATH}.`,
        diff || current || '(removed)',
        'Choose commit (commit them apart), use (build with them without committing), or leave (build without them).',
      ].join('\n'),
      EXIT.refused,
      `ask the person, then run wl build start ${run.slug} --settings <commit|use|leave>.`,
    )
  }
  const { heard, reply } = requireReply(events, root, io)
  const settings = { choice, hash: fingerprint, contentHash: hash(current) }
  appendEvent(store, run.id, root, {
    type: 'build.settings-decided',
    settings,
    heard,
    ...(reply ? { replyAt: reply.at } : {}),
  })
  return settings
}

export function copySettings(root: string, work: string, selected: SettingsDecision) {
  const text = content(root)
  if (hash(text) !== selected.contentHash)
    throw new CliError(
      'The uncommitted settings changed since the person chose them.',
      EXIT.refused,
      'run wl build start again to review the settings.',
    )
  if (text === null) rmSync(configFile(work), { force: true })
  else {
    mkdirSync(dirname(configFile(work)), { recursive: true })
    writeFileSync(configFile(work), text)
  }
}

export function verifyChosenSettings(work: string, selected: SettingsDecision) {
  if (settingsHash(work) !== selected.contentHash)
    throw new CliError(
      'The uncommitted settings changed since the person chose them.',
      EXIT.refused,
      'run wl build start again to review the settings.',
    )
}

export function verifyUsedSettings(work: string, run: RunState) {
  if (run.settingsDecision?.choice !== 'use') return
  if (settingsHash(work) !== run.settingsDecision.contentHash)
    throw new CliError(
      'The uncommitted settings changed since the person chose them.',
      EXIT.refused,
      'ask the person to restore the chosen settings before continuing.',
    )
}

export const leavesSettingsUncommitted = (run: RunState) => run.settingsDecision?.choice === 'use'
