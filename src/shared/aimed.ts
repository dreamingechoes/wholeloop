// Writes a command so that it acts in its own project, wherever it is pasted (#687).

import { homedir } from 'node:os'
import { shellWord } from './shell.js'

/**
 * The home of the person who runs `wl`, from the variables of this command so that a test can have
 * its own.
 */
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

/** A command that acts only on this change, and only while it is as it was at this moment. */
export const aimedAt = (
  command: string,
  { project, moment, env }: { project: string; moment: string; env: NodeJS.ProcessEnv },
) => command.replace(/^wl /, `wl --in ${shownPath(project, env)} --seen ${moment} `)
