// Reviews eight specs that pass every rule of wl, six of them with one known mistake, so what the
// angles find and invent can be read next to what it costs (#527).
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { JsonOutput } from '../../src/contracts/output.js'
import { withLocationEnv } from '../../src/state/location.js'
import { specPath } from '../../src/workspace/paths.js'
import { modelArgs } from '../smoke/factory.js'
import { prepareFixture } from '../smoke/fixture.js'

const USAGE =
  'npm run measure:specs -- --client <claude|opencode> --model <model> [--case <name>] --confirm [--out <directory>]'
const CASES = 'measure/specs/cases'
/** Each review starts up to six clients, and every client is a large program. */
const AT_ONCE = 2

async function review(work: string, name: string, client: 'claude' | 'opencode', model: string) {
  mkdirSync(work, { recursive: true })
  const fixture = prepareFixture(process.cwd(), work, client, model)
  for (const file of ['server.js', 'titles.js', 'titles.test.js']) fixture.git('rm', '-q', file)
  cpSync('measure/research/project', fixture.project, { recursive: true })
  await modelArgs(fixture, client, model, { review: model })
  fixture.saveSetup()
  const idea = readFileSync(join(CASES, name, 'idea.txt'), 'utf8').trim()
  const text = readFileSync(join(CASES, name, 'spec.md'), 'utf8')
  const type = /^type: (.+)$/m.exec(text)?.[1] ?? 'feat'
  await fixture.scripted('plan', 'start', name, idea, '--type', type)
  writeFileSync(
    withLocationEnv(fixture.env, () => specPath(fixture.project, name)),
    text,
  )
  await fixture.scripted('plan', 'check', name)
  const started = Date.now()
  const { output } = await fixture.command([
    ...['plan', 'review', name, '--client', client, '--model', model, '--json'],
  ])
  const seconds = Math.round((Date.now() - started) / 1000)
  const { review, result } = JSON.parse(output) as JsonOutput<'wholeloop/plan-review@2'>
  const angles = review.angles ?? []
  const turns = angles.flatMap(({ turns }) => turns)
  return {
    name,
    seconds,
    complete: result.state === 'complete',
    tokens: turns.reduce((sum, { tokens }) => sum + (tokens ?? 0), 0),
    turns: turns.length,
    lines: angles.flatMap(({ angle, score, findings }) => [
      `- **${angle}: ${score ?? 'no answer'}**`,
      ...findings.map(
        ({ line, level, note, asks, verdict, reason }) =>
          `  - ${level}, ${verdict ?? 'not looked at again'} — spec.md:${line} — ${note}${asks ? ` For the person: ${asks}` : ''}${reason ? ` (${reason})` : ''}`,
      ),
    ]),
  }
}

export async function main(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      client: { type: 'string' },
      model: { type: 'string' },
      case: { type: 'string', multiple: true },
      confirm: { type: 'boolean' },
      out: { type: 'string' },
    },
  })
  const { client, model } = values
  if (!values.confirm) {
    console.error(`Refusing to run the measurement: it spends client quota. Use ${USAGE}.`)
    return 3
  }
  if ((client !== 'claude' && client !== 'opencode') || !model) {
    console.error(`Use ${USAGE}.`)
    return 2
  }
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'wl-specs-')))
  const out = resolve(values.out ?? join(work, 'report'))
  const pending = values.case ?? readdirSync(CASES).sort()
  const results: Awaited<ReturnType<typeof review>>[] = []
  mkdirSync(out, { recursive: true })
  // Written after each one, because a case that fails should not lose what the others cost.
  const report = () =>
    writeFileSync(
      join(out, 'specs.md'),
      [
        `# Eight specs with ${model}`,
        '',
        'measure/specs/README.md says what is wrong with each one.',
        ...[...results]
          .sort((a, b) => a.name.localeCompare(b.name))
          .flatMap(({ name, seconds, tokens, turns, lines }) => [
            '',
            `## ${name}`,
            '',
            `${tokens} output tokens in ${turns} turns, ${seconds}s.`,
            '',
            ...lines,
          ]),
        '',
      ].join('\n'),
    )
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let name = pending.shift(); name; name = pending.shift()) {
        results.push(await review(join(work, name), name, client, model))
        report()
        console.log(`${name}: ${results.at(-1)?.complete ? 'reviewed' : 'incomplete'}`)
      }
    }),
  )
  console.log(`Specs report: ${join(out, 'specs.md')}`)
  return results.every(({ complete }) => complete) ? 0 : 1
}
