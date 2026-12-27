// The end of what each check printed when a change passed (#685), and the lines that matter of the last
// ones that failed (#687). The record says only that they passed or not, and somebody who asks for proof
// or has to decide may want to read it. It stays in the store until a person shows it.
import type { CheckOutcome } from '../check/run.js'
import { relevantLines } from '../check/summary.js'
import { array, number, object, string, type Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { withoutSecrets } from '../shared/secrets.js'
import { ANSI } from '../shared/text.js'
import { readRunFile, writeRunFile } from '../state/store.js'

const FILE = 'check-output.json'
const FAILED = 'check-failure.json'
const LINES = 40
const LENGTH = 4000
const WIDE = 300

const kept = object({
  attempt: number,
  tree: string,
  checks: array(object({ name: string, output: string })),
})
type KeptOutput = Value<typeof kept>

const failed = object({
  attempt: number,
  tree: string,
  checks: array(object({ name: string, lines: array(string) })),
})
type KeptFailure = Value<typeof failed>

const endOf = (output: string) =>
  output.replace(ANSI, '').trimEnd().split('\n').slice(-LINES).join('\n').slice(-LENGTH)

/** The secrets go out now: later nobody has the environment that the check ran with. */
export function keepOutput(
  store: string,
  run: string,
  given: { attempt: number; tree: string; checks: readonly CheckOutcome[]; env: NodeJS.ProcessEnv },
): void {
  const { attempt, tree, checks, env } = given
  const value: KeptOutput = {
    ...{ attempt, tree },
    checks: checks.map(({ name, output }) => ({
      name,
      output: endOf(withoutSecrets(output ?? '', env)),
    })),
  }
  writeRunFile(store, run, FILE, `${JSON.stringify(value, null, 2)}\n`)
}

/** What the checks printed when they passed, or null when it was not kept. */
export function readOutput(store: string, run: string): KeptOutput | null {
  try {
    const value: unknown = JSON.parse(readRunFile(store, run, FILE) ?? 'null')
    return matches(kept, value) ? value : null
  } catch {
    return null
  }
}

/**
 * Keep the few lines that explain each check that failed, without the secrets that the environment
 * has.
 */
export function keepFailure(
  store: string,
  run: string,
  given: { attempt: number; tree: string; checks: readonly CheckOutcome[]; env: NodeJS.ProcessEnv },
): void {
  const { attempt, tree, checks, env } = given
  const value: KeptFailure = {
    ...{ attempt, tree },
    checks: checks
      .filter(({ exitCode, timedOut }) => exitCode !== 0 || timedOut)
      .map(({ name, output }) => ({
        name,
        lines: relevantLines(withoutSecrets(output ?? '', env), LINES).map((line) =>
          line.slice(0, WIDE),
        ),
      })),
  }
  writeRunFile(store, run, FAILED, `${JSON.stringify(value, null, 2)}\n`)
}

/** Only for the attempt that the record speaks of, because each one writes over the last. */
export function readFailure(
  store: string,
  run: string,
  { attempt, tree }: Pick<KeptFailure, 'attempt' | 'tree'>,
): KeptFailure | null {
  try {
    const value: unknown = JSON.parse(readRunFile(store, run, FAILED) ?? 'null')
    return matches(failed, value) && value.attempt === attempt && value.tree === tree ? value : null
  } catch {
    return null
  }
}
