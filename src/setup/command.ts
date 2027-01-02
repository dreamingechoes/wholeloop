// wl setup: what is ready, what is worth a choice and what is in the way of a first change, on one
// page that needs no model (#483). Looking writes nothing; applying and trying are asked for.

import { skillInvoker } from '../agent/skill.js'
import { setupCommand as preparation, worktreeLinks } from '../check/chosen.js'
import { CONFIG_PATH } from '../check/config.js'
import { detectChecks } from '../check/detect.js'
import type { TestSource } from '../check/test-source.js'
import type { SetupReport } from '../contracts/setup.js'
import { installedLines } from '../install/client.js'
import { confirmed, isOwnTerminal, whereFrom } from '../person/place.js'
import { noteShown } from '../policy/shown.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { checkAdvice } from './advice.js'
import { grantAlone, requirePerson } from './alone.js'
import {
  appliedReport,
  applySetup,
  changesNothing,
  NO_PICKS,
  type Picks,
  type Plan,
  picksFrom,
  planReport,
  planSetup,
} from './apply.js'
import { commandsIn } from './commands.js'
import { askTests, keep, sourceFrom, type Tried, testSetting, UNREAD, WAYS } from './evidence.js'
import { stepLines } from './lines.js'
import { type Look, lookAt } from './look.js'
import { projectQuestions } from './questions.js'
import { readingLine, readOnce } from './reading.js'
import { askAll, type Read } from './talk.js'
import { type Trial, trySetup } from './trial.js'

const LOOK = 'wl setup [--page | --json]'
const APPLY =
  'wl setup --apply <code> [<choice>=<value>|<choice>=none ...] [--shared] [--preview] [--json]'
const TRY = 'wl setup --try [test-report=<file>|test-format=<lines>] [--shared] [--json]'

const table = (rows: string[][]) => {
  const widths = [0, 1].map((column) => Math.max(...rows.map((row) => (row[column] ?? '').length)))
  return rows.map(
    (row) =>
      `  ${row
        .map((cell, column) => (column < row.length - 1 ? cell.padEnd(widths[column] ?? 0) : cell))
        .join('  ')}`,
  )
}

const blockedLines = (blocked: Look['blocked']) =>
  blocked.flatMap(({ name, detail, next }) => [`  ${name}: ${detail}`, `    ${next}`])

/** Settings that cannot be read are in the way already, and applying says so again. */
function proposal(look: Look): Plan {
  try {
    return planSetup(look, NO_PICKS, false)
  } catch {
    return {
      ...{
        checks: [],
        clients: [],
        settings: [],
        recipes: [],
        variables: [],
        configs: {},
        outside: [],
      },
      ...{ policy: null, withoutWalls: false, answers: null },
    }
  }
}

const report = (look: Look): SetupReport => ({
  code: look.code,
  ready: look.ready,
  choices: look.choices,
  blocked: look.blocked,
  outside: proposal(look).outside,
  ...(look.project.length ? { project: look.project } : {}),
  ...(look.questions.length ? { questions: look.questions } : {}),
})

/** A key belongs in the environment, so wl asks for no value and names only the variable. */
const variableLines = ({ variables }: Pick<Plan, 'variables'>) =>
  variables.length
    ? [
        '',
        'Missing in this environment. Set them where wl runs, and never in a file of the repository',
        ...table(variables.map(({ name, help, recipe }) => [name, `${help}, for ${recipe}`])),
      ]
    : []

/** Everything that applying writes, in the words that the person reads before they accept it. */
function summary(plan: Plan, shared: boolean): string {
  const rows = [
    ...plan.checks.map(({ name, command }) => [`check ${name}`, command]),
    ...plan.settings.map(({ key, value, layer }) => [
      key,
      `${value}${shared && layer === 'project' ? ', only for you' : ''}`,
    ]),
    ...plan.recipes.map((name) => ['recipe', name]),
    ...plan.clients.map(({ id }) => ['skills', `of wl, for ${id}`]),
  ]
  return [
    shared
      ? 'This will be set, for everybody who uses this repository'
      : 'This will be set, only for you',
    ...(rows.length ? table(rows) : ['  No setting changes.']),
    ...(plan.policy
      ? ['', 'You let wl work alone', ...plan.policy.map((line) => `  ${line}`)]
      : []),
    ...variableLines(plan),
    ...(plan.outside.length
      ? ['', 'Written outside the repository', ...plan.outside.map((file) => `  ${file}`)]
      : []),
  ].join('\n')
}

function page(look: Look): string {
  const { code, ready, choices, blocked, project } = look
  const named = project.find(({ name }) => name === 'check')?.options ?? []
  const plan = proposal(look)
  const example = choices.some(({ name, value }) => name === 'approvals' && value !== 'spec')
    ? 'approvals=spec'
    : 'approvals=spec-and-result'
  return [
    'Ready',
    ...table(ready.map(({ name, detail }) => [name, detail])),
    '',
    'For you to choose',
    ...table(choices.map(({ name, value, reason }) => [name, value, reason])),
    '',
    'In the way',
    ...(blocked.length ? blockedLines(blocked) : ['  Nothing.']),
    ...(named.length
      ? [
          '',
          'Commands that the project names, for you to declare the one that proves a change',
          ...table(named.map(({ value, from = '' }) => [value, `from ${from}`])).map(
            (line) => `  ${line}`,
          ),
        ]
      : []),
    '',
    ...(plan.outside.length
      ? ['Applying writes outside the repository:', ...plan.outside.map((file) => `  ${file}`)]
      : []),
    'Every other setting has a default that works. wl config show lists them.',
    changesNothing(plan)
      ? `Next: ${blocked.length ? 'solve what is in the way' : 'wl setup --try proves that a build works here'}. To change a choice: wl setup --apply ${code} ${example}`
      : `Next: wl setup --apply ${code}, or change a choice: wl setup --apply ${code} ${example}`,
  ].join('\n')
}

function look(io: Io, root: string, json: boolean | undefined): number {
  const found = lookAt(root, io)
  if (json) printJson(io, 'wholeloop/setup@2', report(found))
  else io.out(page(found))
  return found.blocked.length ? EXIT.negative : EXIT.ok
}

interface Options {
  shared?: boolean | undefined
  preview?: boolean | undefined
  json?: boolean | undefined
}

async function apply(io: Io, root: string, args: string[], options: Options): Promise<number> {
  const { shared = false, preview, json } = options
  const [first, ...rest] = args
  const code = first && !first.includes('=') ? first : undefined
  const picks = picksFrom(code ? rest : args, APPLY)
  const found = lookAt(root, io)
  const plan = planSetup(found, picks, shared)
  if (!changesNothing(plan) && code !== found.code)
    throw new CliError(
      code
        ? 'What wl setup finds has changed since that page, so nothing was applied.'
        : 'Nothing was applied: the code says which page you read.',
      EXIT.refused,
      'read wl setup, then run the command it ends with.',
    )
  if (preview) {
    noteShown(root, io, summary(plan, shared))
    const planned = { ...planReport(found, plan), ...(plan.policy ? { policy: plan.policy } : {}) }
    if (json) printJson(io, 'wholeloop/setup@2', { ...report(found), preview: planned })
    else io.out(`${summary(plan, shared)}\nNothing was written.`)
    return EXIT.ok
  }
  if (changesNothing(plan)) {
    if (json)
      printJson(io, 'wholeloop/setup@2', {
        ...report(found),
        applied: { settings: [], recipes: [], outside: [] },
      })
    else io.out('Nothing to apply: this repository already has all of it.\nNext: wl setup --try')
    return EXIT.ok
  }
  const { choices } = picks
  // What wl leaves open is for the person, and so is how much is decided without them.
  const theirs =
    picks.checks.length > 0 ||
    choices.has('approvals') ||
    found.questions.some(({ name }) => choices.has(name as never))
  // A script of the person has nobody to ask, and it can set each of them without this command.
  const model = ['session', 'client'].includes(whereFrom(io).is)
  return write(io, found, plan, options, theirs && model)
}

async function write(
  io: Io,
  found: Look,
  plan: Plan,
  { shared = false, json }: Options,
  answered = false,
  asked = false,
): Promise<number> {
  const { root } = found
  // Before the first write: what the person did not give has to leave nothing behind.
  if (plan.policy || answered) requirePerson(root, io, summary(plan, shared))
  // The questions of wl setup already showed all of it and had their yes.
  if (plan.policy && !asked) {
    ;(json ? io.err : io.out)(summary(plan, shared))
    await confirmed(io, 'Set it, and let wl work alone like this?', 'Nothing was written')
  }
  const installed = applySetup(found, plan)
  const policy = plan.policy ? await grantAlone(root, io, plan.withoutWalls) : undefined
  const lacking = plan.variables.map(({ recipe }) => recipe)
  const readings = await readOnce(
    root,
    io.env,
    plan.recipes.filter((name) => !lacking.includes(name)),
  )
  const applied = {
    ...appliedReport(found, plan, installed, policy),
    ...(readings.length ? { readings } : {}),
  }
  if (json) {
    printJson(io, 'wholeloop/setup@2', { ...report(found), applied })
    return EXIT.ok
  }
  const [main] = plan.clients
  const blocked = found.blocked.filter(({ name }) => name !== 'Checks' || !plan.checks.length)
  const { command } = skillInvoker(io.env, root, main)('wl-plan', '<idea>')
  io.out(
    [
      ...(applied.checks ?? []).map(
        ({ name, command, file }) => `Set the check ${name} to ${command} in ${file}.`,
      ),
      ...applied.settings.map(({ key, value, file }) => `Set ${key} to ${value} in ${file}.`),
      ...applied.recipes.map((name) => `Applied the recipe ${name}.`),
      ...readings.map(readingLine),
      ...variableLines(plan),
      ...(policy ? [`Granted ${policy}. wl policy show has its limits.`] : []),
      ...(applied.outside.length
        ? ['Written outside the repository:', ...applied.outside.map((file) => `  ${file}`)]
        : []),
      ...(shared && plan.configs.shared
        ? [`Review ${CONFIG_PATH} and commit it, so that everyone has it.`]
        : []),
      ...installed.flatMap(({ client }, index) => {
        const adapter = plan.clients[index]
        return adapter ? installedLines(adapter, client, found.context, command) : []
      }),
      ...(blocked.length ? ['Still in the way:', ...blockedLines(blocked)] : []),
      'Next: wl setup --try',
    ].join('\n'),
  )
  return EXIT.ok
}

/** Asks what is open, shows what the answers write, and writes it only after a yes. */
async function talk(io: Io, root: string, read: Read): Promise<number> {
  const found = lookAt(root, io)
  const asked = found.project.length > 0
  // What is about to be asked is not in the way yet.
  const blocked = found.blocked.filter(({ name }) => name !== 'Checks' || !asked)
  const say = (text: string) => io.out(text)
  say(['Ready', ...table(found.ready.map(({ name, detail }) => [name, detail]))].join('\n'))
  if (blocked.length) say(['\nIn the way', ...blockedLines(blocked)].join('\n'))
  const leave = () => {
    say('\nNothing was written.')
    return EXIT.negative
  }
  for (;;) {
    const answers = await askAll([...found.project, ...found.questions], say, read)
    if (!answers) return leave()
    let plan: Plan
    try {
      const picks: Picks = picksFrom(answers, APPLY)
      plan = planSetup(found, picks, false)
    } catch (error) {
      if (!(error instanceof CliError)) throw error
      say(`\n${error.message}\nAnswer again, or leave with Ctrl+C.`)
      continue
    }
    say(`\n${summary(plan, false)}`)
    const answer = (await read('\nSet it? y, n, or c to change an answer: '))?.toLowerCase()
    if (answer === 'c') continue
    if (answer !== 'y' && answer !== 'yes') return leave()
    if (changesNothing(plan)) say('Nothing to write: this repository already has all of it.')
    else await write(io, found, plan, {}, false, true)
    const test = await read('\nTry a build in a worktree of its own now? [Y/n] ')
    if (test === null || /^n/i.test(test)) return EXIT.ok
    return tryUntilProven(io, root, read, plan.checks.length > 0)
  }
}

/** The commands of the person can be wrong the first time, and the trial is what tells. */
async function tryUntilProven(io: Io, root: string, read: Read, asked: boolean): Promise<number> {
  const say = (text: string) => io.out(text)
  // A lockfile already says it, and Nothing would take that away.
  const unprepared = !preparation(null, root)
  for (;;) {
    const tried = await trial(io, root, false, undefined, undefined, true)
    if (tried.trial.passed) {
      if (!tried.trial.tests?.read)
        await askTests(root, tried.output, say, read, (tests) => trial(io, root, false, tests))
      return EXIT.ok
    }
    // A convention is only a proposal until its trial passes.
    if (!asked && detectChecks(root).source === 'config') return EXIT.negative
    const change = await read('\nChange the command, or what runs before it? [Y/n] ')
    if (change === null || /^n/i.test(change)) return EXIT.negative
    const answers = await askAll(projectQuestions(commandsIn(root), unprepared), say, read)
    if (!answers?.length) return EXIT.negative
    const found = lookAt(root, io)
    const plan = planSetup({ ...found, choices: [] }, picksFrom(answers, APPLY), false, true)
    say(`\n${summary(plan, false)}`)
    if (!/^y/i.test((await read('\nSet it? y or n: ')) ?? '')) return EXIT.negative
    await write(io, found, plan, {}, false, true)
  }
}

/** What usually solves a failure, from the most specific thing that is known about it. */
function nextStep(io: Io, root: string, trial: Trial): string {
  if (trial.passed) return skillInvoker(io.env, root)('wl-plan', '<idea>').command
  if (trial.missing.length) {
    const found = lookAt(root, io)
    const links = [...new Set([...worktreeLinks(found.config), ...trial.missing])].join(',')
    return `wl setup --apply ${found.code} links=${links}, then wl setup --try`
  }
  const unable = [trial.setup, ...trial.checks].find((step) => step?.couldNotRun)
  if (unable)
    return `${unable.couldNotRun}: install it, correct the command with wl config, or set setup to the command that installs it. Then wl setup --try`
  return trial.setup?.passed === false
    ? 'wl config set setup "<the command that installs what the checks need>", then wl setup --try'
    : checkAdvice(root, trial)
}

async function trial(
  io: Io,
  root: string,
  json: boolean | undefined,
  tests?: TestSource,
  after?: (tried: Trial) => string | null,
  /** Whether a person is asked next about tests that nobody could read. */
  asks = false,
): Promise<Tried> {
  const stop = new AbortController()
  const interrupted = () => stop.abort()
  for (const name of ['SIGINT', 'SIGTERM'] as const) process.on(name, interrupted)
  let result: Trial
  let output = ''
  try {
    result = await trySetup(root, io, stop.signal, (line) => io.err(line), undefined, {
      ...(tests ? { tests } : {}),
      seen: (text) => {
        output = text
      },
    })
  } finally {
    for (const name of ['SIGINT', 'SIGTERM'] as const) process.removeListener(name, interrupted)
  }
  if (stop.signal.aborted)
    throw new CliError(
      'Interrupted. The worktree of the trial was removed.',
      EXIT.negative,
      'wl setup --try',
    )
  const kept = after?.(result) ?? null
  const next = nextStep(io, root, result)
  if (json) printJson(io, 'wholeloop/setup-try@1', { ...result, next })
  else
    io.out(
      [
        `Tried ${result.base} (${result.commit.slice(0, 7)}) in a worktree of its own, now removed.`,
        ...(result.linked.length ? [`Linked ${result.linked.join(', ')}.`] : []),
        ...(result.setup ? stepLines('setup', result.setup) : ['Nothing to install.']),
        ...result.checks.flatMap((check) => stepLines(check.name, check)),
        ...(result.setup?.passed === false ? ['The setup failed, so no check ran.'] : []),
        ...(result.missing.length
          ? [
              `The failure names ${result.missing.join(', ')}, which Git ignores and a new worktree does not have.`,
            ]
          : []),
        ...(result.passed
          ? [
              'A build can work here.',
              ...(asks && !result.tests?.read ? [] : testLines(result, !after && !tests)),
            ]
          : []),
        ...(kept ? [kept] : []),
        `Next: ${next}`,
      ].join('\n'),
    )
  return { trial: result, output }
}

/** What the trial says about the tests, with the ways to read them where nobody is going to ask. */
function testLines({ tests }: Trial, ways: boolean): string[] {
  if (!tests) return []
  if (tests.read)
    return [`wl can read which tests ran: ${tests.read} ${tests.read === 1 ? 'test' : 'tests'}.`]
  return [
    UNREAD,
    ...(tests.problem ? [`  Because ${tests.problem}.`] : []),
    ...(tests.lines ?? []).map((line) => `    ${line}`),
    ...(ways ? WAYS.map((way) => `  ${way}`) : []),
  ]
}

/** Tries a way of reading the tests, and keeps it only when it read some. */
async function tryTests(io: Io, root: string, args: string[], options: Options): Promise<number> {
  const [setting, another] = args.map(testSetting)
  if (!setting || another) throw usageError('Give one way of reading the tests.', TRY)
  let read = false
  const { trial: tried } = await trial(io, root, options.json, sourceFrom(setting), ({ tests }) => {
    const from = setting.key === 'test-report' ? 'report' : 'format'
    read = tests?.from === from
    return read
      ? keep(root, setting, options.shared ?? false)
      : `Nothing was set: ${setting.key} read no test.`
  })
  return tried.passed && read ? EXIT.ok : EXIT.negative
}

export const setupCommand: Command = {
  summary: 'Get this repository ready for its first change',
  forms: [
    {
      usage: LOOK,
      schemas: ['setup@2'],
      does: 'Read the repository and ask what it does not say. It writes nothing before you accept.',
      example: 'wl setup',
    },
    {
      name: '--apply',
      usage: APPLY,
      schemas: ['setup@2'],
      does: 'Write the answers to the questions, as a client does after asking you.',
      options: { shared: 'Keep them in .wholeloop/config.json, for everyone who works here.' },
    },
    {
      name: '--try',
      usage: TRY,
      schemas: ['setup-try@1'],
      does: 'Prove in a separate worktree that the checks run and that wl can read their tests.',
      options: {
        shared: 'Keep the way to read the tests in .wholeloop/config.json, for everyone.',
      },
      example: 'wl setup --try',
    },
  ],
  options: {
    page: 'Print what it found and its questions, without asking them here.',
    apply:
      'The code that wl setup printed. When the repository changed since then, nothing is written.',
    '<choice>':
      'The name of a question or of a proposed choice with its value, as in work=spec or check="npm test". none leaves it as it is.',
    preview: 'Show what the answers would write, and write nothing.',
    try: 'Run the preparation and the checks once. The worktree is removed afterwards.',
    'test-report=<file>': 'The file where the checks write a report in the JUnit format.',
    'test-format=<lines>': 'How a line of the checks says that a test passed or failed.',
  },
  negative: 'Something is missing before a change can start, or the trial did not pass.',
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      {
        apply: { type: 'boolean' },
        try: { type: 'boolean' },
        shared: { type: 'boolean' },
        preview: { type: 'boolean' },
        page: { type: 'boolean' },
        json: { type: 'boolean' },
      },
      [LOOK, APPLY, TRY].join(' | '),
      true,
    )
    if (values.apply && values.try)
      throw usageError('Choose --apply or --try.', `${APPLY} | ${TRY}`)
    if (!values.apply && !values.try && (positionals.length || values.shared))
      throw usageError('Choices and --shared belong to --apply and --try.', `${APPLY} | ${TRY}`)
    if (!values.apply && values.preview) throw usageError('--preview belongs to --apply.', APPLY)
    const root = requireRoot(io.cwd)
    if (values.apply) return apply(io, root, positionals, values)
    if (values.try && (positionals.length || values.shared))
      return tryTests(io, root, positionals, values)
    if (values.try)
      return (await trial(io, root, values.json)).trial.passed ? EXIT.ok : EXIT.negative
    // A client that runs this has its own way of asking, and nobody at this terminal.
    const asks = values.page || values.json || !isOwnTerminal(io.env) ? undefined : io.line
    if (!asks) return look(io, root, values.json)
    const { project, questions } = lookAt(root, io)
    return project.length || questions.length ? talk(io, root, asks) : look(io, root, false)
  },
}
