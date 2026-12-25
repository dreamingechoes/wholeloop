// wl setup: what is ready, what is worth a choice and what is in the way of a first change, on one
// page that needs no model (#483). Looking writes nothing; applying and trying are asked for.
import { requireRoot } from '../check/command.js'
import { CONFIG_PATH, worktreeLinks } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import type { SetupReport } from '../contracts/setup.js'
import { installedLines } from '../install/client.js'
import {
  appliedReport,
  applySetup,
  changesNothing,
  type Plan,
  picksFrom,
  planSetup,
} from './apply.js'
import { type Look, lookAt } from './look.js'
import { type Trial, trySetup } from './trial.js'

const LOOK = 'wl setup [--json]'
const APPLY = 'wl setup --apply <code> [<choice>=<value>|<choice>=none ...] [--shared] [--json]'
const TRY = 'wl setup --try [--json]'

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
    return planSetup(look, new Map(), false)
  } catch {
    return { client: null, settings: [], recipes: [], configs: {}, outside: [] }
  }
}

const report = (look: Look): SetupReport => ({
  code: look.code,
  ready: look.ready,
  choices: look.choices,
  blocked: look.blocked,
  outside: proposal(look).outside,
})

function page(look: Look): string {
  const { code, ready, choices, blocked } = look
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
  if (json) printJson(io, 'wholeloop/setup@1', report(found))
  else io.out(page(found))
  return found.blocked.length ? EXIT.negative : EXIT.ok
}

function apply(
  io: Io,
  root: string,
  args: string[],
  { shared = false, json }: { shared?: boolean | undefined; json?: boolean | undefined },
): number {
  const [first, ...rest] = args
  const code = first && !first.includes('=') ? first : undefined
  const picks = picksFrom(code ? rest : args, APPLY)
  const found = lookAt(root, io)
  const plan = planSetup(found, picks, shared)
  if (changesNothing(plan)) {
    if (json)
      printJson(io, 'wholeloop/setup@1', {
        ...report(found),
        applied: { settings: [], recipes: [], outside: [] },
      })
    else io.out('Nothing to apply: this repository already has all of it.\nNext: wl setup --try')
    return EXIT.ok
  }
  if (code !== found.code)
    throw new CliError(
      code
        ? 'What wl setup finds has changed since that page, so nothing was applied.'
        : 'Nothing was applied: the code says which page you read.',
      EXIT.refused,
      'read wl setup, then run the command it ends with.',
    )
  const installed = applySetup(found, plan)
  const applied = appliedReport(found, plan, installed)
  if (json) {
    printJson(io, 'wholeloop/setup@1', { ...report(found), applied })
    return EXIT.ok
  }
  const adapter = plan.client
  const { command } = skillInvoker(io.env, root, adapter ?? undefined)('wl-plan', '<idea>')
  io.out(
    [
      ...applied.settings.map(({ key, value, file }) => `Set ${key} to ${value} in ${file}.`),
      ...applied.recipes.map((name) => `Applied the recipe ${name}.`),
      ...(applied.outside.length
        ? ['Written outside the repository:', ...applied.outside.map((file) => `  ${file}`)]
        : []),
      ...(shared && plan.configs.shared
        ? [`Review ${CONFIG_PATH} and commit it, so that everyone has it.`]
        : []),
      ...(installed && adapter ? installedLines(adapter, installed, found.context, command) : []),
      ...(found.blocked.length ? ['Still in the way:', ...blockedLines(found.blocked)] : []),
      'Next: wl setup --try',
    ].join('\n'),
  )
  return EXIT.ok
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
    : `run the check in your checkout. If it fails there too, fix ${trial.base} first, because every build starts from it. If it passes, a new worktree lacks something that Git ignores${trial.checks.some(({ location }) => location) ? ', or the environment of run.project lacks something that the check needs, such as a network' : ''}`
}

const stepLines = (name: string, step: NonNullable<Trial['setup']>) => [
  `${step.passed ? '✓' : step.couldNotRun ? '?' : '✗'} ${name}  ${step.command}  ${step.seconds}s${step.location ? `  in ${step.location}` : ''}`,
  ...(step.couldNotRun
    ? [`    could not run: ${step.couldNotRun}`]
    : (step.output ?? []).map((line) => `    ${line}`)),
]

async function trial(io: Io, root: string, json: boolean | undefined): Promise<number> {
  const stop = new AbortController()
  const interrupted = () => stop.abort()
  for (const name of ['SIGINT', 'SIGTERM'] as const) process.on(name, interrupted)
  let result: Trial
  try {
    result = await trySetup(root, io, stop.signal, (line) => io.err(line))
  } finally {
    for (const name of ['SIGINT', 'SIGTERM'] as const) process.removeListener(name, interrupted)
  }
  if (stop.signal.aborted)
    throw new CliError(
      'Interrupted. The worktree of the trial was removed.',
      EXIT.negative,
      'wl setup --try',
    )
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
        ...(result.passed ? ['A build can work here.'] : []),
        `Next: ${next}`,
      ].join('\n'),
    )
  return result.passed ? EXIT.ok : EXIT.negative
}

export const setupCommand: Command = {
  summary: 'Get this repository ready for its first change',
  usage: [LOOK, APPLY, TRY],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      {
        apply: { type: 'boolean' },
        try: { type: 'boolean' },
        shared: { type: 'boolean' },
        json: { type: 'boolean' },
      },
      [LOOK, APPLY, TRY].join(' | '),
      true,
    )
    if (values.apply && values.try)
      throw usageError('Choose --apply or --try.', `${APPLY} | ${TRY}`)
    if (!values.apply && (positionals.length || values.shared))
      throw usageError('Choices and --shared belong to --apply.', APPLY)
    const root = requireRoot(io.cwd)
    if (values.apply) return apply(io, root, positionals, values)
    return values.try ? trial(io, root, values.json) : look(io, root, values.json)
  },
}
