// Researches one question with known facts twice, in one conversation and with a reader for each
// source, so what each way finds, gets wrong and costs can be read side by side (#526).
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { ADAPTERS } from '../../adapters/index.js'
import { runTurn } from '../../src/shared/headless.js'
import { withLocationEnv } from '../../src/state/location.js'
import { briefPath } from '../../src/workspace/paths.js'
import { modelArgs } from '../smoke/factory.js'
import { prepareFixture } from '../smoke/fixture.js'

const USAGE =
  'npm run measure:research -- --client <claude|opencode> --model <model> [--way <session|angles>] --confirm [--out <directory>]'
const SLUG = 'orders-export-limit'
const QUESTION = 'Should the limit of an orders export go up, and what would have to change first?'
const SOURCES = [
  ['usage', 'How much each part of the product is used, from the weekly report'],
  ['decisions', 'What the team decided about the product, and why'],
  ['support', 'What customers write to the support team about'],
] as const
type Way = 'session' | 'angles'

async function research(work: string, client: 'claude' | 'opencode', model: string, way: Way) {
  mkdirSync(work, { recursive: true })
  const fixture = prepareFixture(process.cwd(), work, client, model)
  for (const name of ['server.js', 'titles.js', 'titles.test.js']) fixture.git('rm', '-q', name)
  cpSync('measure/research/project', fixture.project, { recursive: true })
  // Outside the project, so its readers cannot find in a file what they have to ask for.
  const sources = join(work, 'sources')
  cpSync('measure/research/sources', sources, { recursive: true })
  await modelArgs(fixture, client, model, { review: model })
  for (const [key, value] of [
    ['run-review', 'off'],
    ['research-client', client],
    ['research-model', model],
    ['research-angles', way === 'angles' ? 'on' : 'off'],
  ] as const)
    await fixture.scripted('config', 'set', key, value, '--user')
  await fixture.scripted('config', 'set', 'research-budget', '200k')
  for (const [name, about] of SOURCES)
    await fixture.scripted(
      ...['config', 'bind', `research.${name}`, 'command'],
      ...[
        `node ${join(sources, 'find.mjs')} ${join(sources, `${name}.md`)}`,
        '--about',
        about,
        '--user',
      ],
    )
  fixture.saveSetup()
  const adapter = ADAPTERS[client]
  if (!adapter) throw new Error(`No adapter for ${client}.`)
  const prompt = `${adapter.invoke('wl-discover', QUESTION)}\nUse the slug ${SLUG}. Ask me nothing: the question is complete, and I will read the brief later.`
  const invocation = adapter.headless.start({ prompt, model })
  const log = join(work, 'commands.jsonl')
  const started = Date.now()
  const turn = await runTurn(
    client,
    invocation.args,
    fixture.project,
    { ...fixture.env, ...invocation.env, WL_SMOKE_COMMAND_LOG: log },
    40 * 60_000,
  )
  const seconds = Math.round((Date.now() - started) / 1000)
  writeFileSync(join(work, 'turn.jsonl'), turn.output)
  const file = withLocationEnv(fixture.env, () => briefPath(fixture.project, SLUG))
  const command = async (...args: string[]) => (await fixture.command(args)).output.trim()
  return {
    way,
    seconds,
    finished: fixture.status(SLUG)?.phase === 'briefed',
    brief: existsSync(file) ? readFileSync(file, 'utf8') : 'No brief was written.',
    cost: await command('cost', SLUG),
    log: await command('log', SLUG),
  }
}

export async function main(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      client: { type: 'string' },
      model: { type: 'string' },
      way: { type: 'string' },
      confirm: { type: 'boolean' },
      out: { type: 'string' },
    },
  })
  const { client, model, way } = values
  if (!values.confirm) {
    console.error(`Refusing to run the measurement: it spends client quota. Use ${USAGE}.`)
    return 3
  }
  if (
    (client !== 'claude' && client !== 'opencode') ||
    !model ||
    (way && way !== 'session' && way !== 'angles')
  ) {
    console.error(`Use ${USAGE}.`)
    return 2
  }
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'wl-research-')))
  const out = resolve(values.out ?? join(work, 'report'))
  const ways: Way[] = way ? [way as Way] : ['session', 'angles']
  // One after the other, because two at once would share the limits of the same account.
  const results: Awaited<ReturnType<typeof research>>[] = []
  for (const each of ways) results.push(await research(join(work, each), client, model, each))
  mkdirSync(out, { recursive: true })
  const names = { session: 'One conversation', angles: 'A reader for each source' }
  writeFileSync(
    join(out, 'research.md'),
    [
      `# One question with ${model}`,
      '',
      'measure/research/README.md has the ten facts.',
      ...results.flatMap(({ way, seconds, finished, brief, cost, log }) => [
        '',
        `# ${names[way]}: ${finished ? 'finished' : 'not finished'} in ${seconds}s`,
        '',
        brief,
        '',
        '```text',
        cost,
        '',
        log,
        '```',
      ]),
      '',
    ].join('\n'),
  )
  console.log(`Research report: ${join(out, 'research.md')}`)
  return results.every(({ finished }) => finished) ? 0 : 1
}
