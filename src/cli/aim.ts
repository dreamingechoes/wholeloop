// The words before a command that say where it acts and what its writer had seen (#687). A command is
// copied from a page that can be old, and pasted in a terminal that can be in another project.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { HEADLESS } from '../shared/headless.js'
import { shellWord } from '../shared/shell.js'
import type { RunEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import { readRun } from '../state/store.js'
import { CliError, EXIT, usageError } from './errors.js'
import type { Io } from './io.js'

const AIM_USAGE = 'wl [--in <project>] [--seen <moment>] <command> [options]'

/** These tell somebody about the work, and the work stays where it was. */
const ONLY_TOLD: readonly RunEvent['type'][] = [
  ...(['factory.escalated', 'factory.notified', 'factory.commented'] as const),
  ...(['factory.moved', 'factory.seen'] as const),
]

/** What the record of a change had when somebody looked. It only grows, so its length says it. */
export const momentOf = (run: string, events: readonly RunEvent[]) =>
  `${run}:${events.filter(({ type }) => !ONLY_TOLD.includes(type)).length}`

const homeOf = (env: NodeJS.ProcessEnv) => env.HOME || homedir()

/** A folder as a shell reads it, without the name of the account that is in its path. */
export function shownPath(path: string, env: NodeJS.ProcessEnv): string {
  const home = homeOf(env)
  if (path === home) return '~'
  // The shell expands it only outside quotes.
  return path.startsWith(`${home}/`)
    ? `~/${shellWord(path.slice(home.length + 1))}`
    : shellWord(path)
}

/** The same command for this change only, as it was at this moment. */
export const aimedAt = (
  command: string,
  { project, moment, env }: { project: string; moment: string; env: NodeJS.ProcessEnv },
) => command.replace(/^wl /, `wl --in ${shownPath(project, env)} --seen ${moment} `)

function requireSeen(moment: string, io: Io): void {
  const [, run = ''] = /^([\w-]+):\d+$/.exec(moment) ?? []
  if (!run) throw usageError('--seen takes what wl view wrote.', AIM_USAGE)
  const events = readRun(storeRoot(io.env), run)
  if (events.length && momentOf(run, events) === moment) return
  const slug = run.replace(/-[\da-f]+$/, '')
  throw new CliError(
    events.length
      ? `${slug} went on after this command was copied, so nothing was done.`
      : `There is no record of ${slug} here, so nothing was done.`,
    EXIT.refused,
    events.length ? `look at it again with wl view ${slug}.` : 'check it with wl status --all.',
  )
}

/** Takes those words out, once what they ask for is true. */
export function aim(argv: readonly string[], io: Io): { argv: string[]; io: Io } {
  const rest = [...argv]
  let aimed = io
  while (rest[0] === '--in' || rest[0] === '--seen') {
    const [option, value] = rest.splice(0, 2)
    if (!value) throw usageError(`${option} needs a value.`, AIM_USAGE)
    if (io.env[HEADLESS])
      throw new CliError(
        `A turn that wl started works only on its own change, so it cannot use ${option}.`,
        EXIT.refused,
        'run the command without it.',
      )
    if (option === '--seen') {
      requireSeen(value, io)
      continue
    }
    // Whoever does not use a shell gives it as it was written.
    const folder = value.startsWith('~/')
      ? join(homeOf(io.env), value.slice(2))
      : resolve(io.cwd, value)
    if (!existsSync(folder))
      throw new CliError(
        `There is no folder ${value}, so nothing was done.`,
        EXIT.refused,
        'if the project moved, tell wl with wl repo moved <old path> <new path>.',
      )
    aimed = { ...io, cwd: folder }
  }
  return { argv: rest, io: aimed }
}
