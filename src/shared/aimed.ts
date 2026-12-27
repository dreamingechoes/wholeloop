// Writes a command so that it acts in its own project, wherever it is pasted (#687).

import { homedir } from 'node:os'
import { shellWord } from './shell.js'

export const homeOf = (env: NodeJS.ProcessEnv) => env.HOME || homedir()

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
