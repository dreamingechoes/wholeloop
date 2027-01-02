// The invented projects where the examples of the documentation run (#715), and what their commands print.
// No model takes part: a script plays it.
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { shownExamples } from '../../scripts/page-text.mjs'
import { COMMANDS } from '../../src/cli/commands.js'
import { look } from '../../src/cli/look.js'
import { run } from '../../src/cli/run.js'
import { program } from '../../src/shared/program.js'
import { standIn } from '../../src/shared/stand-ins.js'
import { withLocationEnv } from '../../src/state/location.js'
import { findRun } from '../../src/state/runs.js'
import { inventProject } from '../../src/tour/invented.js'
import { specPath } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'
import { withoutColour } from '../helpers/terminal.js'
import * as project from './examples-project.js'

const WRITE = process.env.WHOLELOOP_WRITE_EXAMPLES === 'yes'
const COLUMNS = 100
/** Without a zone it is the hour of this machine, so a text with the hour is the same in every one. */
const NOW = '2026-12-07T09:00:00'
export const MINUTE = 60_000

const STORIES = 'docs/stories/'
type Pages = 'stories' | 'reference'
/** The commands that have an example of their own in the reference. */
export const EXAMPLES = Object.values(COMMANDS).flatMap(({ forms }) =>
  forms.flatMap(({ example }) => (example ? [example] : [])),
)
/** The commands that the pages show with their output. A story has the ones of its own project. */
export function linesOf(which: Pages): string[] {
  const shown = shownExamples(process.cwd())
    .filter(({ path }) => path.startsWith(STORIES) === (which === 'stories'))
    .map(({ command }) => command)
    .filter((line) => !Object.hasOwn(project.BY_HAND, line))
    .sort()
  return [...new Set([...(which === 'reference' ? EXAMPLES : []), ...shown])]
}

/** What is kept of them: what a person does in one file, and the work of a policy in the other. */
export const keptOf = (which: Pages): Record<string, string>[] =>
  ['examples', 'alone'].map((name) =>
    JSON.parse(readFileSync(`docs/${which}/${name}.json`, 'utf8')),
  )

/** What each line printed first, in the test file that runs now. */
let printed: Record<string, string> = {}
/**
 * Each of these lines that the test file ran printed what is kept. That none is left without a file is for
 * page-text.test.ts, which reads them all.
 */
export function expectKept(file: string, lines: readonly string[]) {
  const now = Object.fromEntries(
    lines.filter((line) => printed[line] !== undefined).map((line) => [line, printed[line]]),
  )
  if (WRITE) writeFileSync(file, `${JSON.stringify(now, null, 2)}\n`)
  const saved: Record<string, string> = JSON.parse(readFileSync(file, 'utf8'))
  // Early Node 22 puts the assertion before the counts. Keep checking its exact output while
  // the published examples use the current reporter.
  if (!WRITE && /^22\.13\./.test(process.versions.node)) {
    const counts = '    ℹ tests 2\n    ℹ suites 0\n    ℹ pass 1'
    for (const [command, output] of Object.entries(saved)) {
      if (!output.includes(counts)) continue
      const detail = output.includes('the month has its name')
        ? `    AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    + actual - expected
    + '7 November 2026'
    at TestContext.<anonymous> (~/code/dates/dates.test.js:6:45)
    expected: '7 December 2026',`
        : `    AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    + actual - expected
    + 'My  first  note'
    at TestContext.<anonymous>
    (~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/tidy-titles/title.test.js:6:53)
    expected: 'My first note',`
      saved[command] = output.replace(counts, detail)
    }
  }
  expect(now, 'Run npm run docs:examples when the change is meant.').toEqual(saved)
}

/**
 * Every case starts at the same moment, and each file with nothing printed: two files of one worker
 * share this module, and the same line says something else in each.
 */
export function atTheSameMoment() {
  beforeAll(() => {
    printed = {}
  })
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) })
  })
  afterEach(() => {
    vi.useRealTimers()
  })
}

/** The programs that wl needs, and nothing else of this machine. */
const TOOLS = [
  ...['git', 'sh', 'ps', 'env', 'cat', 'rm', 'mkdir', 'dirname', 'sed', 'true', 'grep'],
  // What a turn needs to call wl from inside its environment.
  ...['date', 'mv', 'sleep'],
]
const MODEL = 'local-model'
/** Every program that an example starts lives in the same moment. */
const CLOCK = `import { readFileSync } from 'node:fs'
const now = Number(readFileSync(new URL('./now', import.meta.url), 'utf8'))
const Real = Date
globalThis.Date = class extends Real {
  constructor(...given) {
    if (given.length) super(...given)
    else super(now)
  }
  static now() { return now }
}
`
/** Asks instead of working, while there is a question, and finds what the scene says in a review. */
const ASKS = `import { existsSync, readFileSync, appendFileSync, renameSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
const at = (name) => new URL(name, import.meta.url)
const { WHOLELOOP_HEADLESS_STEP, WHOLELOOP_HEADLESS_CHECK, WHOLELOOP_HEADLESS } = process.env
if (WHOLELOOP_HEADLESS_STEP === 'angle' && existsSync(at('found.json'))) {
  const does = WHOLELOOP_HEADLESS_CHECK.endsWith('/refute') ? 'verdict' : 'finding'
  for (const line of JSON.parse(readFileSync(at('found.json'), 'utf8'))[WHOLELOOP_HEADLESS_CHECK] ?? []) {
    const words = [...line.matchAll(/"([^"]*)"|(\\S+)/g)].map((match) => match[1] ?? match[2])
    const { status, stderr } = spawnSync('wl', ['review', does, WHOLELOOP_HEADLESS, ...words], { encoding: 'utf8' })
    if (status) appendFileSync(at('model.log'), line + stderr)
  }
}
// The readers of the criteria look at the file of the change, so their answer changes when it does.
if (WHOLELOOP_HEADLESS_STEP === 'reserve' && existsSync(at('readers.json'))) {
  const { file, wrong, criterion, failure, met, judge, tests } = JSON.parse(readFileSync(at('readers.json'), 'utf8'))
  const { requested } = JSON.parse(process.argv[3].split('<evidence>\\n')[1].split('\\n')[0])
  const role = WHOLELOOP_HEADLESS_CHECK
  const fails = readFileSync(file, 'utf8').includes(wrong)
  const answer = ({ part, text }) => ({ part, ...(fails && text.includes(criterion) ? failure : met) })
  const reply =
    role === 'split'
      ? { criteria: requested.map(({ id, text }) => ({ id, parts: [text] })) }
      : role === 'tests'
        ? { tests: requested.files.map((file) => ({ file, ...tests })) }
        : requested.parts
          ? { answers: requested.parts.map(answer) }
          : judge
  const session = role + '-' + process.pid
  const usage = { input: 6000, cacheRead: 0, cacheWrite: 0, output: 900 }
  appendFileSync(at('session-' + session + '.jsonl'), JSON.stringify({ at: new Date().toISOString(), role: 'agent', message: 'one', model: 'small', usage }) + '\\n')
  console.log(JSON.stringify({ session, message: JSON.stringify(reply) }))
  process.exit(0)
}
// A build that goes back writes the files of its correction.
if (WHOLELOOP_HEADLESS_STEP === 'build' && existsSync(at('corrected.json'))) {
  if (existsSync(at('built'))) renameSync(at('corrected.json'), at('change.json'))
  else writeFileSync(at('built'), '')
}
if (existsSync(at('question')) && process.argv[2] !== '--version') {
  const session = 'plan-question'
  const usage = { input: 1200, cacheRead: 0, cacheWrite: 0, output: 640 }
  appendFileSync(at('session-' + session + '.jsonl'), JSON.stringify({ at: new Date().toISOString(), role: 'agent', message: 'one', model: 'small', usage }) + '\\n')
  console.log(JSON.stringify({ session, message: readFileSync(at('question'), 'utf8') }))
} else {
  // A session that goes on after an answer still knows who approves. This script has no memory.
  if (process.argv[2] === 'plan-question') process.argv[3] += ' --by policy'
  await import('./model.mjs')
}
`

export function invented(files: Readonly<Record<string, string>> = project.FILES) {
  const folder = realpathSync(tempDir())
  const bin = join(folder, 'bin')
  const clock = ['--import', join(bin, 'clock.mjs')]
  const own = inventProject(folder, { PATH: process.env.PATH }, files, clock)
  const tools = join(folder, 'tools')
  mkdirSync(tools)
  symlinkSync(process.execPath, join(tools, 'node'))
  // The one beside Node.js, because a version manager puts a script with needs of its own on the PATH.
  symlinkSync(join(dirname(process.execPath), 'npm'), join(tools, 'npm'))
  for (const name of TOOLS) symlinkSync(program(name, process.env), join(tools, name))
  const write = (name: string, text: string) => writeFileSync(join(bin, name), text)
  write('clock.mjs', CLOCK)
  write('asks.mjs', ASKS)
  write(
    'model.mjs',
    standIn('model.mjs')
      .replace('input: 1,', 'input: 9000,')
      .replace('output: 1 ', 'output: 1400 '),
  )
  write('client.mjs', standIn('client.mjs').replaceAll('rehearsed-model', MODEL))
  const timed = (name: string, file: string) =>
    writeExecutable(
      join(bin, name),
      `#!/bin/sh\nexec node --import ${bin}/clock.mjs ${file} "$@"\n`,
    )
  timed('wl', resolve('dist/wl.mjs'))
  timed(MODEL, join(bin, 'asks.mjs'))
  writeExecutable(join(bin, 'claude'), '#!/bin/sh\necho 2.1.0\n')
  const env = { ...own.env, PATH: `${bin}${delimiter}${tools}` }

  /** Moves the clock of this process and of the ones that it starts, which record sessions with it. */
  const pass = (ms: number) => {
    vi.setSystemTime(Date.now() + ms)
    // A client reads while the watch advances. Truncating the active file can give it an empty
    // string, which Number interprets as 1970. Its usage would then predate the entire turn.
    write('next-tick', String(Date.now()))
    renameSync(join(bin, 'next-tick'), join(bin, 'now'))
  }

  /** The same words in every machine and on every day. */
  const steady = (text: string) =>
    text
      .replaceAll(realpathSync(own.root), '~/code/dates')
      .replaceAll(join(folder, 'home'), '~')
      .replaceAll(join(folder, 'projects'), '~/.wholeloop/projects')
      .replaceAll(join(folder, 'store'), '~/.local/share/wholeloop')
      .replace(/\btitles-[0-9a-f]{10}\b/g, 'dates-5b0e7c91d2')
      .replaceAll('https://code.invalid/tour/titles', 'https://github.com/example/dates')
      .replace(/T\d\d:\d\d:\d\d(?:\.\d+)?Z/g, 'T09:00:00Z')
      .replace(/\b(policy|review)-[0-9a-f]{6}\b/g, '$1-4c21d7')
      .replace(/(\/runs\/[a-z-]+)-[0-9a-f]{6}\b/g, '$1-4c21d7')
      .replace(/(--apply )[0-9a-f]{6}\b/g, '$17d1f3a')
      .replace(/\b[0-9a-f]{40}\b/g, '9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02')
      .replace(/((?:[Cc]ommit|Committed|as|at|for|in|main|passed:) \(?)[0-9a-f]{7}\b/g, '$19f2c41b')
      .replace(/\b[0-9a-f]{64}\b/g, '7be1c09f'.repeat(8))
      .replace(/ \d\d:\d\d UTC/g, ' 09:00 UTC')
      // The time of a check ends its line, and a whole number of seconds has no decimals.
      .replace(/(?<=^[✓✗].* {2})\d+(?:\.\d+)?s$/gm, '0.3s')
      .replace(/\b\d+\.\d+s\b/g, '0.3s')
      .replace(/(?<![.\d])[1-9]\d?s\b/g, '40s')
      .replace(/^\d+(?:\.\d+)? seconds/gm, '2.1 seconds')
      // What a policy has spent of its time.
      .replace(/\b[1-9]\d*(?=\/\d+s\b)/g, '40')
      .replace(/\(\d+(?:\.\d+)?ms\)/g, '(0.4ms)')
      // Each version of Node.js explains a test that fails in its own words.
      .replace(/(✖ failing tests:\n)[\s\S]*?(?=^FAIL )/gm, '$1    …\n')

  return {
    ...own,
    ...{ env, bin, write, steady, pass },
    /** The next time that a story runs this line, the page shows what it prints then. */
    again: (line: string) => {
      delete printed[line]
    },
    here: <T>(act: () => T): T => withLocationEnv(env, act),
    work: (slug: string) => withLocationEnv(env, () => findRun(own.store, own.root, slug)),
    doc: (slug: string, name: string, text: string) =>
      withLocationEnv(env, () =>
        writeFileSync(join(dirname(specPath(own.root, slug)), name), text),
      ),
    /** What a person typed. An example of the reference is kept, and the rest only has to end well. */
    async wl(line: string, code = 0, cwd = own.root) {
      const args = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((match) =>
        (match[1] ?? match[2] ?? '').replace(/^~/, join(folder, 'home')),
      )
      pass(7 * MINUTE)
      const io = memoryIo(cwd, env)
      const ended = await run(args.slice(1), io)
      const text = [...io.stdout, ...io.stderr].join('\n')
      expect(ended, `${line}\n${text}`).toBe(code)
      const seen = withoutColour(look(steady(text), COLUMNS))
      // Another scene can need the same command, and a page shows the one of the first.
      printed[line] ??= seen
      return text
    },
  }
}
export type Project = ReturnType<typeof invented>

export const bind = (f: Project, point: string, command: string) =>
  f.wl(`wl config bind ${point} command "${command}" --user`)

/** A project where a script does the work of every phase, and nobody gave a policy. */
export async function scripted(files: Readonly<Record<string, object>>) {
  const f = invented()
  for (const [name, value] of Object.entries(files)) f.write(name, JSON.stringify(value))
  await f.wl(`wl config set client.${MODEL} ${join(f.bin, 'client.mjs')} --user`)
  await f.wl(`wl config set run-client ${MODEL} --user`)
  return f
}

/**
 * The turns and the checks work in a stand-in of a container, as the pages say. This computer has no walls of its
 * own, so the stand-in hides what a trial looks for.
 */
export async function enclose(f: Project) {
  const standIn = readFileSync('test/fixtures/run/environment.mjs', 'utf8')
  // The service of the model is the one thing that a turn has to reach.
  f.write('turns-lets-service', '')
  // With the names of the recipes, because a page shows which one was tried.
  for (const [point, name] of [
    ['run.agent', 'agent-docker'],
    ['run.project', 'container-docker'],
  ] as const) {
    writeExecutable(join(f.bin, name), standIn)
    await bind(f, point, name)
  }
}

/** Builds an approved change with these files, and leaves its commit. */
export async function build(f: Project, slug: string, files: Readonly<Record<string, string>>) {
  await f.wl(`wl build start ${slug}`)
  const worktree = resolve(f.root, f.work(slug)?.worktree ?? '')
  const save = (given: Readonly<Record<string, string>>) => {
    for (const [name, text] of Object.entries(given)) writeFileSync(join(worktree, name), text)
  }
  save(files)
  return save
}

/** Merges the pull request of a change, as a person does it on the code host. */
export function merge(f: Project, slug: string) {
  const { branch, commit } = f.work(slug) ?? {}
  f.git('merge', '--quiet', '--ff-only', branch ?? '')
  f.git('push', '--quiet', 'origin', 'main')
  const mergedAt = new Date().toISOString()
  f.pull({ state: 'MERGED', mergedAt, mergeCommit: { oid: commit } })
}

/** A project with a queue, a policy and a script in place of the model. */
export async function alone(slug: string) {
  const f = invented()
  f.write('queue.json', JSON.stringify(project.QUEUE))
  f.write('change.json', JSON.stringify(project.changeOf(slug, project.TASK.title)))
  await bind(f, 'tasks.queue', `cat ${join(f.bin, 'queue.json')}`)
  await f.wl('wl config set queue-authors ada --user')
  await f.wl(`wl config set client.${MODEL} ${join(f.bin, 'client.mjs')} --user`)
  await f.wl(`wl config set run-client ${MODEL} --user`)
  await f.wl('wl config set review-minimum 8 --user')
  await enclose(f)
  await f.wl('wl policy grant --until draft --points spec,result --review angles')
  return f
}

// Each story of docs/stories, in the order in which its page tells it.
