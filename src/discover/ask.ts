// wl discover ask: put one query to a place that is a command (#511). The query travels in a variable,
// so nothing in it can run, and what comes back is data for the research and is not recorded.
import { CliError, EXIT } from '../shared/errors.js'
import { runCommand } from '../shared/process.js'
import type { Place } from './places.js'

const TIMEOUT_MS = 120_000
/** An answer longer than this costs more to read than it says. */
const KEPT = 20_000

interface Answer {
  /** Null when the place did not answer. */
  answer: string | null
  cut: boolean
  problem?: string
}

/** The command of a place of this question, or the way to ask it when it is not one. */
export function commandOf(places: readonly Place[], name: string, slug: string): string {
  const place = places.find((candidate) => candidate.name === name)
  const refuse = (message: string, next: string) => new CliError(message, EXIT.refused, next)
  if (!place)
    throw refuse(
      `${name} is not one of the sources of ${slug}: ${places.map((one) => one.name).join(', ')}.`,
      'ask one of them, or tell the person which place is missing.',
    )
  if (place.channel === 'command' && place.source) return place.source
  throw refuse(
    `${name} is not a command that wl can run.`,
    place.channel === 'tool'
      ? `ask it with your own tool ${place.source}.`
      : place.channel === 'person'
        ? `ask the person: ${place.source}.`
        : 'read it with the tools of your client.',
  )
}

/** What the place answered, or why it did not. A long answer is cut and says so. */
export async function askCommand(
  command: string,
  query: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<Answer> {
  const { stdout, timedOut, exitCode } = await runCommand(command, {
    cwd,
    captureStdout: true,
    env: { ...env, WHOLELOOP_RESEARCH_QUERY: query, CI: '1', NO_COLOR: '1' },
    timeoutMs: TIMEOUT_MS,
  })
  const failed = (problem: string) => ({ answer: null, cut: false, problem })
  // Its output can hold what the place answered, so only the way it ended is repeated.
  if (timedOut) return failed('its command ran out of time')
  if (exitCode !== 0) return failed(`its command exited with ${exitCode}`)
  const text = (stdout ?? '').trim()
  if (!text) return failed('its command printed nothing')
  return { answer: text.slice(0, KEPT), cut: text.length > KEPT }
}
