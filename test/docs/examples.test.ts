// The examples of the reference are what these commands print in an invented project (#715), so a page
// never shows an output that wl does not have. No model takes part: a script plays it. After a change of
// a text, npm run docs:examples writes them again.
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { shownExamples } from '../../scripts/page-text.mjs'
import { COMMANDS } from '../../src/cli/commands.js'
import { look } from '../../src/cli/look.js'
import { run } from '../../src/cli/run.js'
import { program } from '../../src/shared/program.js'
import { standIn } from '../../src/shared/stand-ins.js'
import { withLocationEnv } from '../../src/state/location.js'
import { reservedFolder } from '../../src/state/reserved.js'
import { findRun } from '../../src/state/runs.js'
import { inventProject } from '../../src/tour/invented.js'
import { specPath } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'
import { withoutColour } from '../helpers/terminal.js'
import * as project from './examples-project.js'

const FILE = 'docs/reference/examples.json'
const WRITE = process.env.WHOLELOOP_WRITE_EXAMPLES === 'yes'
const COLUMNS = 100
/** Without a zone it is the hour of this machine, so a text with the hour is the same in every one. */
const NOW = '2026-12-07T09:00:00'
const MINUTE = 60_000

const examples = Object.values(COMMANDS).flatMap(({ forms }) =>
  forms.flatMap(({ example }) => (example ? [example] : [])),
)
/** The steps and the guides show some more, and a page never has an output that nobody saw. */
const shown = [...new Set(shownExamples(process.cwd()).map(({ command }) => command))].filter(
  (line) => !examples.includes(line) && !Object.hasOwn(project.BY_HAND, line),
)
const kept = [...examples, ...shown.sort()]
const printed: Record<string, string> = {}

/** The programs that wl needs, and nothing else of this machine. */
const TOOLS = ['git', 'sh', 'ps', 'env', 'cat', 'rm', 'mkdir', 'dirname', 'sed', 'true']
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
const ASKS = `import { existsSync, readFileSync, appendFileSync } from 'node:fs'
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
if (existsSync(at('question')) && process.argv[2] !== '--version') {
  const session = 'plan-question'
  const usage = { input: 1200, cacheRead: 0, cacheWrite: 0, output: 640 }
  appendFileSync(at('session-' + session + '.jsonl'), JSON.stringify({ at: new Date().toISOString(), role: 'agent', message: 'one', model: 'small', usage }) + '\\n')
  console.log(JSON.stringify({ session, message: readFileSync(at('question'), 'utf8') }))
} else await import('./model.mjs')
`

function invented(files: Readonly<Record<string, string>> = project.FILES) {
  const folder = realpathSync(tempDir())
  const bin = join(folder, 'bin')
  const clock = ['--import', join(bin, 'clock.mjs')]
  const own = inventProject(folder, { PATH: process.env.PATH }, files, clock)
  const tools = join(folder, 'tools')
  mkdirSync(tools)
  symlinkSync(process.execPath, join(tools, 'node'))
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
      .replace(/\(\d+(?:\.\d+)?ms\)/g, '(0.4ms)')
      // Each version of Node.js explains a test that fails in its own words.
      .replace(/(✖ failing tests:\n)[\s\S]*?(?=^FAIL )/gm, '$1    …\n')

  return {
    ...own,
    ...{ env, bin, write, steady },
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
      vi.setSystemTime(Date.now() + 7 * MINUTE)
      write('now', String(Date.now()))
      const io = memoryIo(cwd, env)
      const ended = await run(args.slice(1), io)
      const text = [...io.stdout, ...io.stderr].join('\n')
      expect(ended, `${line}\n${text}`).toBe(code)
      const seen = withoutColour(look(steady(text), COLUMNS))
      if (examples.includes(line)) printed[line] = seen
      // Another scene can need the same command, and a page shows the one of the first.
      if (shown.includes(line)) printed[line] ??= seen
      return text
    },
  }
}
type Project = ReturnType<typeof invented>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) })
})
afterEach(() => {
  vi.useRealTimers()
})

const bind = (f: Project, point: string, command: string) =>
  f.wl(`wl config bind ${point} command "${command}" --user`)

describe('the examples of the reference', () => {
  it('a change, from its question to its result', async () => {
    const f = invented()
    await f.wl('wl discover start date-formats "Which date formats do we use?"')
    await f.wl('wl discover check date-formats')
    f.doc('date-formats', 'brief.md', project.BRIEF)
    await f.wl('wl discover finish date-formats')
    await f.wl('wl frame start unreadable-dates "People do not understand our dates"')
    f.doc('unreadable-dates', 'problem.md', project.PROBLEM)
    await f.wl('wl frame decide unreadable-dates go --note "Support answers this every week"')
    await f.wl('wl done unreadable-dates --note "The team of invoices plans it"')
    writeFileSync(join(f.bin, 'exposure'), '0')
    await f.wl(`wl config bind flag.new-dates command "cat ${join(f.bin, 'exposure')}" --user`)
    const skill = join(f.root, '.claude/skills/release-notes')
    mkdirSync(skill, { recursive: true })
    writeFileSync(
      join(skill, 'SKILL.md'),
      '---\nname: release-notes\ndescription: Writes what a release changes for customers.\n---\n',
    )
    f.git('add', '-A')
    f.git('commit', '--quiet', '-m', 'docs: say how to write the release notes')
    f.git('push', '--quiet', 'origin', 'main')
    await f.wl('wl config bind comms.customers repository-skill release-notes --user')
    await f.wl('wl plan start clear-dates "Show dates as day, month and year"')
    f.doc('clear-dates', 'spec.md', project.SPEC)
    await f.wl('wl plan check clear-dates')
    await f.wl('wl plan approve clear-dates')
    await f.wl('wl next')
    await f.wl('wl build start clear-dates')
    const worktree = f.work('clear-dates')?.worktree ?? ''
    for (const [name, text] of Object.entries(project.BUILT))
      writeFileSync(join(resolve(f.root, worktree), name), text)
    await f.wl('wl prepare clear-dates comms.customers')
    await f.wl('wl check --for clear-dates')
    await f.wl('wl confirm clear-dates "An invoice is easy to read" --note "I read three"')
    await f.wl('wl build finish clear-dates')
    await f.wl('wl build commit clear-dates --message "feat(dates): name the month"')
    await f.wl('wl status clear-dates')
    await f.wl('wl status')
    await f.wl('wl pr clear-dates')
    await f.wl('wl pr clear-dates --status')
    const { branch, commit } = f.work('clear-dates') ?? {}
    f.git('merge', '--quiet', '--ff-only', branch ?? '')
    f.git('push', '--quiet', 'origin', 'main')
    const mergedAt = new Date().toISOString()
    f.pull({ state: 'MERGED', mergedAt, mergeCommit: { oid: commit } })
    await f.wl('wl release clear-dates')
    await f.wl('wl rollout clear-dates')
    await f.wl('wl learn clear-dates --metric questions-about-dates --value 1')
    await f.wl('wl learn clear-dates --no-wait')
    await f.wl('wl log clear-dates')
    await f.wl('wl open clear-dates')
    await f.wl('wl open clear-dates --print')
    await f.wl('wl view --no-open')
    await f.wl('wl view clear-dates --to clear-dates.html')
    await f.wl('wl view --verify clear-dates.html')
    await f.wl('wl open clear-dates --to clear-dates.md')
    // Each step to more people, as somebody does it: decide, change the flag and have it read.
    for (const percent of ['25', '100']) {
      await f.wl('wl rollout clear-dates --decision widen --note "Nobody wrote to support"')
      writeFileSync(join(f.bin, 'exposure'), percent)
      await f.wl('wl rollout clear-dates --applied')
    }
    await f.wl('wl learn clear-dates --decision keep --note "It did what we wanted"')
    await f.wl('wl clean clear-dates')
    await f.wl('wl lessons')
    await f.wl('wl plan start other-languages "Show dates in other languages"')
    await f.wl('wl drop other-languages "The new calendar solves it"')
    await f.wl('wl plan start short-names "Write short dates in a list"')
    // Nobody could say when this is done, so wl does not take it.
    f.doc('short-names', 'spec.md', project.SPEC.replace(/ — checked by the person/, ''))
    await f.wl('wl plan check short-names', 1)
  })

  it('a project that is prepared', async () => {
    const f = invented()
    await f.wl('wl install claude')
    const file = join(f.folder, 'home/.claude/settings.json')
    const settings = JSON.parse(readFileSync(file, 'utf8'))
    settings.permissions.allow = ['Bash(wl:*)']
    writeFileSync(file, JSON.stringify(settings))
    await f.wl('wl doctor')
    await f.wl('wl setup')
    await f.wl('wl setup --try')
    await f.wl('wl check')
    await f.wl('wl check --list')
    // The change of the example with a month that is not right, so that a check fails.
    for (const [name, text] of Object.entries(project.BUILT))
      writeFileSync(join(f.root, name), text.replace('month - 1', 'month - 2'))
    await f.wl('wl check --bail', 1)
    for (const name of Object.keys(project.BUILT))
      writeFileSync(join(f.root, name), project.FILES[name] ?? '')
    await f.wl('wl config set approvals spec')
    await f.wl('wl config bind metric.questions-about-dates person "the inbox of support"')
    await f.wl('wl config add-check syntax "node --check dates.js"')
    await f.wl('wl config show')
    writeFileSync(join(f.root, 'AGENTS.md'), '# Rules\n\n- A date is never written by hand.\n')
    await f.wl('wl rules')
    await f.wl('wl guides')
    await f.wl('wl template spec --default')
    await f.wl('wl review angles')
    await f.wl('wl uninstall claude')
    await f.wl('wl tour --alone')
  })

  /** A project with a queue, a policy and a script in place of the model. */
  async function alone(slug: string) {
    const f = invented()
    f.write('queue.json', JSON.stringify(project.QUEUE))
    f.write('change.json', JSON.stringify(project.changeOf(slug, project.TASK.title)))
    await bind(f, 'tasks.queue', `cat ${join(f.bin, 'queue.json')}`)
    await f.wl('wl config set queue-authors ada --user')
    await f.wl(`wl config set client.${MODEL} ${join(f.bin, 'client.mjs')} --user`)
    await f.wl(`wl config set run-client ${MODEL} --user`)
    await f.wl('wl config set review-minimum 8 --user')
    await f.wl('wl policy grant --until draft --points spec,result --review angles')
    return f
  }

  it('a queue with nobody there', async () => {
    const f = await alone('invoices-show-month-as-number')
    await f.wl('wl policy extend --expires 14')
    await f.wl('wl policy show')
    await f.wl('wl factory next')
    await f.wl('wl factory')
    await f.wl('wl factory report')
    await f.wl('wl policy report')
    await f.wl('wl cost --by difficulty')
    await f.wl('wl policy revoke')
  })

  it('a question of a model, and its answer', async () => {
    const f = await alone('invoices-show-month-as-number')
    f.write('question', 'Should the month have its whole name?')
    await f.wl('wl factory')
    await f.wl('wl status invoices-show-month-as-number')
    await f.wl('wl answer invoices-show-month-as-number "Yes, with its whole name"')
  })

  it('a review from several angles, of a spec and of its change', async () => {
    const f = await alone('clear-dates')
    f.write('found.json', JSON.stringify(project.FOUND))
    await f.wl('wl plan start clear-dates "Show dates as day, month and year"')
    f.doc('clear-dates', 'spec.md', project.SPEC)
    await f.wl('wl plan check clear-dates')
    await f.wl('wl plan review clear-dates')
    await f.wl('wl plan reserve clear-dates')
    f.here(() => {
      const id = f.work('clear-dates')?.id ?? ''
      const folder = reservedFolder(f.store, id)
      writeFileSync(join(folder, 'reserved.md'), project.RESERVED)
      writeFileSync(join(folder, 'one-digit.mjs'), project.ONE_DIGIT)
    })
    await f.wl('wl plan reserve clear-dates --check')
    await f.wl('wl plan check clear-dates')
    await f.wl('wl plan approve clear-dates')
    await f.wl('wl build start clear-dates')
    const worktree = resolve(f.root, f.work('clear-dates')?.worktree ?? '')
    for (const [name, text] of Object.entries(project.BUILT))
      writeFileSync(join(worktree, name), text)
    await f.wl('wl check --for clear-dates')
    await f.wl('wl review run clear-dates')
    await f.wl(
      'wl policy grant --until merged --points spec,result,ready,merge --review angles --merges 3 --preview',
    )
  })

  it('an initiative, and a branch that somebody wrote', async () => {
    const f = invented()
    await f.wl(
      'wl plan start readable-invoices --type initiative "Everybody understands an invoice"',
    )
    f.doc('readable-invoices', 'initiative.md', project.PRD)
    await f.wl('wl plan check readable-invoices')
    await f.wl('wl plan approve readable-invoices')
    await f.wl('wl status readable-invoices')
    await f.wl('wl plan publish readable-invoices')
    f.git('switch', '--quiet', '-c', 'short-dates')
    writeFileSync(join(f.root, 'dates.js'), project.BUILT['dates.js'] ?? '')
    f.git('commit', '--quiet', '-am', 'fix: name the month')
    await f.wl('wl pr start short-dates')
  })

  it('one piece of work with nobody there', async () => {
    const f = await alone('clear-dates')
    await f.wl('wl plan start clear-dates --type fix "Show dates as day, month and year"')
    await f.wl('wl run clear-dates', 3)
    await f.wl('wl cost clear-dates')
    await f.wl('wl cost')
  })

  it('what wl finds by itself', async () => {
    const f = invented()
    f.write('updates.json', JSON.stringify(project.UPDATES))
    f.write('errors.json', JSON.stringify(project.ERRORS))
    await bind(f, 'maintenance.dependencies', `cat ${join(f.bin, 'updates.json')}`)
    await bind(f, 'signals.app-errors', `cat ${join(f.bin, 'errors.json')}`)
    await f.wl('wl config set signals.app-errors.when "people >= 10" --user')
    await f.wl('wl maintain')
    await f.wl('wl maintain show dependencies left-pad')
    await f.wl('wl maintain dismiss dependencies left-pad --reason "We remove it this month"')
    await f.wl('wl signals')
    await f.wl('wl signals --explain E-412')
    await f.wl('wl signals dismiss app-errors E-412 --reason "It comes from a test"')
    await bind(f, 'metric.search-time', 'echo 340')
    await bind(f, 'metric.search-errors', 'echo 0')
    await f.wl('wl goal start faster-search "A search answers in less than 200 ms"')
    f.doc('faster-search', 'goal.md', project.GOAL)
    await f.wl('wl goal check faster-search')
    await f.wl('wl goal approve faster-search')
    await f.wl('wl goal')
    await f.wl('wl learn start price-page --since 2026-12-01 "People find our prices"')
  })

  it('a repository in another folder', async () => {
    const f = invented()
    const old = join(f.folder, 'home/old/dates')
    mkdirSync(dirname(old), { recursive: true })
    f.git('clone', '--quiet', join(f.folder, 'origin.git'), old)
    await f.wl('wl plan start older-dates "Show the dates of older invoices"', 0, old)
    const now = join(f.folder, 'home/code/dates')
    mkdirSync(dirname(now), { recursive: true })
    renameSync(old, now)
    await f.wl('wl repo moved ~/old/dates', 0, now)
  })
})

it('has the output of every example and every line of a page, and of no other command', () => {
  expect(new Set(examples).size).toBe(examples.length)
  expect(kept.filter((line) => printed[line] === undefined)).toEqual([])
  const now = Object.fromEntries(kept.map((line) => [line, printed[line]]))
  if (WRITE) writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`)
  expect(now, 'Run npm run docs:examples when the change is meant.').toEqual(
    JSON.parse(readFileSync(FILE, 'utf8')),
  )
})

it('has an example for every command', () => {
  const without = Object.entries(COMMANDS).filter(([, { forms }]) => !forms.some((f) => f.example))
  expect(without.map(([name]) => name)).toEqual([])
})
