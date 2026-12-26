// Answers of a model that writes reserved checks, for a task that keeps one space in titles.
import { readFileSync } from 'node:fs'
import type { Fixture } from './recovery-fixture.js'

export const MARK = 'heron-4417'
export const EVERY = 'Every group of spaces in a title becomes one'
export const TRIMS = 'A title has no space at its start'
export const NAMED = 'The function is called collapse'

const title = (given: string, expected: string) =>
  `require('node:assert').equal(require('../titles.js')('${given}'), '${expected}', '${MARK}')`
/** One check in the form that the prompt asks for. */
export const written = (rule: string, name: string, text: string, command?: string) =>
  `### ${rule}\nCommand: ${command ?? `node reserved/${name}.js`}\nFile: ${name}.js\n\`\`\`js\n${text}\n\`\`\`\n`

/** Fails today. */
export const every = written(EVERY, 'every', title('a  b   c', 'a b c'))
/** Passes today, and protects what works. */
export const trims = written(TRIMS, 'trims', title(' a', 'a'))
/** Fails today, and no task asked for it. */
export const named = written(
  NAMED,
  'named',
  "require('node:assert').equal(require('../titles.js').name, 'collapse')",
)
/** Cannot start: there is no such program. */
export const absent = written(
  'Titles are short',
  'short',
  '',
  'no-such-program-4417 reserved/short.js',
)

export const asked = (...numbers: number[]) =>
  numbers.map((number) => `${number}. asked: The task says every space.`).join('\n')

export interface Answers {
  writer?: string[]
  reader?: string[]
  /** Commands of wl that a turn tries. */
  calls?: string[][]
  hangs?: number
}
export const answers = (given: Answers) => ({ WHOLELOOP_TEST_RESERVE: JSON.stringify(given) })

interface Logged {
  reserve?: 'writer' | 'reader'
  client: string
  prompt: string
  files: string[]
  argv: string[]
  step?: string
  called?: string
  status?: number
}
export const logged = (f: Pick<Fixture, 'log'>): Logged[] =>
  readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
export const reserving = (f: Pick<Fixture, 'log'>) => logged(f).filter(({ reserve }) => reserve)
