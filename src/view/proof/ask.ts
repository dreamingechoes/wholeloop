// A yes of the person for something that they have to read first (#685, #686). Whoever cannot be asked
// gets it as a refusal, with the flag that says that somebody read it.
import { CliError, EXIT } from '../../cli/errors.js'
import type { Io } from '../../cli/io.js'
import { isOwnTerminal } from '../../shared/person.js'

export async function readFirst(
  io: Io,
  given: { yes?: boolean | undefined; json?: boolean | undefined },
  { shown, question, not }: { shown: string; question: string; not: string },
): Promise<void> {
  if (given.yes) return
  ;(given.json ? io.err : io.out)(shown)
  if (io.line && isOwnTerminal(io.env)) {
    const answer = await io.line(`${question} [y/N] `)
    if (/^y(?:es)?$/i.test(answer?.trim() ?? '')) return
    throw new CliError(`${not}.`, EXIT.refused, 'run it again when you want it.')
  }
  throw new CliError(
    `${not}, because somebody has to read that first.`,
    EXIT.refused,
    'show it to the person, and run it again with --yes when they agree.',
  )
}
