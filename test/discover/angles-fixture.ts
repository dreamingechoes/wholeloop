// A question over four kinds of source, whose readers can be told what each one finds.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { findRun } from '../../src/state/runs.js'
import { repeatFixture } from '../helpers/temp.js'
import { fixture } from '../run/headless-fixture.js'

export const SLUG = 'export-limits'
export const QUESTION = 'Is the limit of an export still right?'
/** The session of the person, which has a conversation of its own. */
export const SESSION = { OPENCODE_SESSION_ID: 'research-session' }

export type Fixture = Awaited<ReturnType<typeof fixture>>
export interface Reader {
  findings?: { at: string; note: string; matters?: boolean }[]
  missing?: string
  results?: Record<number, [string, string?]>
  uses?: { tool: string; failed?: boolean }[]
  calls?: string[][]
  wait?: number
  hangs?: number
  silent?: number
  edits?: boolean
}
export const readers = (plan: Record<string, Reader>) => ({
  WHOLELOOP_TEST_READERS: JSON.stringify(plan),
})

export const CODE: Reader = {
  findings: [
    { at: 'titles.js:1', note: 'The limit is 500 rows.', matters: true },
    { at: 'README.md:1', note: 'The guide still says 100 rows.' },
  ],
}
export const ask = (query: string) => ['discover', 'ask', '<slug>', 'usage', query]
export const USAGE: Reader = {
  calls: [ask('exports over the limit')],
  findings: [
    { at: '"Weekly exports", 2027-01-12', note: '40 exports a week reach it.', matters: true },
  ],
}

export async function angle(f: Fixture, name: string, source: string, question: string) {
  return f.invoke(['discover', 'angle', SLUG, name, '--source', source, question], SESSION)
}
/** A question with the usual two places, a command and a person. Nothing was asked yet. */
export const asked = repeatFixture(
  async () => {
    const f = await fixture()
    writeFileSync(join(f.root, 'README.md'), 'Exports have up to 100 rows.\n')
    writeExecutable(
      join(f.gh.bin, 'usage-report'),
      "#!/usr/bin/env node\nconsole.log('exports: 40')\n",
    )
    const bind = (name: string, channel: string, source: string, about: string) =>
      f.invoke(['config', 'bind', `research.${name}`, channel, source, '--about', about])
    await bind('usage', 'command', 'usage-report', 'How the product is used')
    await bind('support', 'person', 'Marta, who answers the customers', 'What customers ask')
    await f.invoke(['discover', 'start', SLUG, QUESTION], SESSION)
    return f
  },
  (f) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)
export const twoAngles = async () => {
  const f = await asked()
  await angle(f, 'code', 'repository', 'Where is the limit applied?')
  await angle(f, 'numbers', 'usage', 'How many exports reach the limit?')
  return f
}
export const read = (f: Fixture, plan: Record<string, Reader>, extra: NodeJS.ProcessEnv = {}) =>
  f.invoke(['discover', 'run', SLUG], { ...SESSION, ...readers(plan), ...extra })

export const logged = (f: Fixture) =>
  readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
export const turnsOf = (f: Fixture) => logged(f).filter(({ reader }) => reader)
export const researchOf = (f: Fixture) => findRun(f.store, f.root, SLUG)?.research
export const angleOf = (f: Fixture, name: string) =>
  researchOf(f)?.angles?.find(({ angle }) => angle === name)

export const brief = (findings: readonly string[], unknowns = 'None known.') => `---
slug: ${SLUG}
type: brief
---
# Is the limit of an export still right?

## Question
${QUESTION}

## Answer
Most likely, because few exports reach it.

## Findings
${findings.map((finding) => `- ${finding}`).join('\n')}

## Unknowns
${unknowns}
`
const briefFile = (f: Fixture) => join(f.root, '.wholeloop', 'work', SLUG, 'brief.md')
export async function finish(f: Fixture, text: string, args: string[] = [], env = {}) {
  writeFileSync(briefFile(f), text)
  const done = await f.invoke(['discover', 'finish', SLUG, ...args], { ...SESSION, ...env })
  return { ...done, brief: readFileSync(briefFile(f), 'utf8') }
}
export function standing(f: Fixture, name: string, text: string) {
  const folder = join(f.root, '.wholeloop', 'angles', 'research')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${name}.md`), text)
}
