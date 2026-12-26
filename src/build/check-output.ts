// The end of what each check printed when a change passed (#685). The record says only that it passed,
// and somebody who asks for proof may want to read it. It stays in the store until a person shows it.
import type { CheckOutcome } from '../check/run.js'
import { array, number, object, string, type Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { withoutSecrets } from '../shared/secrets.js'
import { ANSI } from '../shared/text.js'
import { readRunFile, writeRunFile } from '../state/store.js'

const FILE = 'check-output.json'
const LINES = 40
const LENGTH = 4000

const kept = object({
  attempt: number,
  tree: string,
  checks: array(object({ name: string, output: string })),
})
export type KeptOutput = Value<typeof kept>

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

export function readOutput(store: string, run: string): KeptOutput | null {
  try {
    const value: unknown = JSON.parse(readRunFile(store, run, FILE) ?? 'null')
    return matches(kept, value) ? value : null
  } catch {
    return null
  }
}
