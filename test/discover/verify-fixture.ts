// A finished brief over the headless fixture, whose client can be told what a checker records.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture } from '../helpers/temp.js'
import { fixture } from '../run/headless-fixture.js'

export const SLUG = 'title-spaces'
export const FINDINGS = [
  "Titles are trimmed, so '  a  ' is 'a'. Source: titles.js:1",
  'Titles are cut at ten characters. Source: titles.js:1',
  'Readers asked for it. Source: https://example.com/survey',
]
export const brief = (findings = FINDINGS, answer = 'Only the ends are trimmed.') => `---
slug: ${SLUG}
type: brief
---
# What happens to spaces in titles?

## Question
What happens to spaces in titles?

## Answer
${answer}

## Findings
${findings.map((finding) => `- ${finding}`).join('\n')}

## Unknowns
None known.
`

type Fixture = Awaited<ReturnType<typeof fixture>>
export const write = (f: Fixture, text: string) =>
  writeFileSync(join(f.root, '.wholeloop', 'work', SLUG, 'brief.md'), text)

/** The person's session has a conversation of its own, which the checker must never see. */
export const SESSION = { OPENCODE_SESSION_ID: 'research-session' }

export const briefed = repeatFixture(
  async () => {
    const f = await fixture()
    await f.invoke(['discover', 'start', SLUG, 'What happens to spaces in titles?'], SESSION)
    write(f, brief())
    await f.invoke(['discover', 'finish', SLUG], SESSION)
    return f
  },
  (f) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)

export const result = (which: number | 'answer', value: string, note?: string) => [
  'discover',
  'result',
  '<slug>',
  String(which),
  value,
  ...(note ? ['--note', note] : []),
]
export const ALL = [
  result(1, 'supported'),
  result(2, 'unsupported', 'The line only trims.'),
  result(3, 'unchecked', 'It is a web page.'),
  result('answer', 'supported'),
]
export const records = (calls: string[][]) => ({ WHOLELOOP_TEST_CHECK: JSON.stringify(calls) })
export const verify = (f: Fixture, calls: string[][], extra: NodeJS.ProcessEnv = {}) =>
  f.invoke(['discover', 'verify', SLUG], { ...SESSION, ...records(calls), ...extra })

export async function printed(f: Fixture, ...args: string[]) {
  const io = memoryIo(f.root, f.environment(SESSION))
  await run(args, io)
  return [...io.stdout, ...io.stderr].join('\n')
}
export const log = (f: Fixture) => readFileSync(f.log, 'utf8')
export const turn = (f: Fixture) => JSON.parse(log(f).split('\n')[0] ?? '{}')
export const researchOf = (f: Fixture) => findRun(f.store, f.root, SLUG)?.research
