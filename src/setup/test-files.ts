// Which files of a project look like tests when none has a usual name (#640). They are proposals: only the
// person knows it, and a wrong answer would let a change prove itself.
import { DEFAULT_TEST_PATHS } from '../check/settings/checks.js'
import { matchesTestPath } from '../check/test-paths.js'
import type { Found } from './commands.js'

const SHOWN = 4
const WORD = /(?:^|[^a-z])(?:tests?|testing|specs?|checks?|proofs?|scenarios?)(?![a-z])/
const CAMEL = /(?:Test|Spec|Check|Proof|Scenario)s?(?![a-z])/
const FOLDER = /^(?:qa|e2e|t|test[a-z]*)$/i
/** What describes the project or runs its tests, and is not one. */
const ASIDE =
  /(?:^|\/)\.|\.(?:md|rst|adoc|txt|json|ya?ml|toml|lock|cfg|ini)$|^(?:bin|scripts?|tools|docs)\//i

const looks = (name: string) => WORD.test(name.toLowerCase()) || CAMEL.test(name)

/** The patterns to propose, with a file of each one, or null when the usual names already find a test. */
export function testFiles(
  paths: readonly string[],
  usual: readonly string[] = DEFAULT_TEST_PATHS.split(','),
): Found[] | null {
  if (paths.some((path) => matchesTestPath(path, usual))) return null
  const found = new Map<string, string>()
  for (const path of paths) {
    if (ASIDE.test(path) || !path.includes('/')) continue
    const parts = path.split('/')
    const file = parts.pop() ?? ''
    const folder = parts.findIndex((part) => FOLDER.test(part) || looks(part))
    const [stem = '', ...ending] = file.split('.')
    const word = stem.split(/(?=[A-Z][a-z])|(?<=[_-])|(?=[_-])/).find((part) => looks(part))
    const pattern =
      folder >= 0
        ? `${parts.slice(0, folder + 1).join('/')}/**`
        : word && ending.length
          ? `**/*${word}*.${ending.at(-1)}`
          : null
    if (pattern && !found.has(pattern)) found.set(pattern, path)
  }
  return [...found].slice(0, SHOWN).map(([command, file]) => ({ command, file }))
}
