// Tells a check that could not start from one that ran and failed (#593): correcting code does not
// install a tool. Only an exit code that a shell keeps for this counts, because a suite can print the
// same words and fail for a reason of its own.
import { ANSI } from '../shared/text.js'

const NOT_FOUND = 127
const NOT_EXECUTABLE = 126

const ABSENT =
  /(?:^|: )(?:line \d+: |\d+: )?([^\s:]+): (?:command not found|not found|No such file or directory)$/
const REFUSED = /(?:^|: )(?:line \d+: |\d+: )?([^\s:]+): Permission denied$/
// make ends with a code of its own. GNU make prints the one of the command, and the make of macOS
// only prints its message.
const MAKE_CODE = /^\w*make(?:\[\d+\])?: \*\*\* .*\bError 12[67]$/
const MAKE_STOP = /^\w*make(?:\[\d+\])?: \*\*\* .*\bError \d+$/
const MAKE_START =
  /^\w*make(?:\[\d+\])?: ([^\s:]+): (?:No such file or directory|Permission denied)$/

/** What is missing, in words, or null when the command started. */
export function couldNotRun(exitCode: number | null, output: string): string | null {
  // The last line first: what stopped the command is at the end.
  const lines = output
    .replace(ANSI, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reverse()
  const stop = lines.findIndex((line) => MAKE_STOP.test(line))
  const make =
    exitCode === 2 &&
    stop >= 0 &&
    (MAKE_CODE.test(lines[stop] ?? '') || MAKE_START.test(lines[stop + 1] ?? ''))
  if (exitCode !== NOT_FOUND && exitCode !== NOT_EXECUTABLE && !make) return null
  for (const line of lines) {
    const absent = ABSENT.exec(line)?.[1]
    if (absent) return `${absent} was not found`
    const refused = REFUSED.exec(line)?.[1]
    if (refused) return `${refused} has no permission to run`
  }
  return exitCode === NOT_EXECUTABLE
    ? 'its command has no permission to run'
    : 'its command was not found'
}
