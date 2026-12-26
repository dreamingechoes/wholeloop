// wl plan reserve: a person adds checks to a plan that whoever builds it never receives (#682). It works
// only in their own terminal, because the session that helps with a plan is often the one that builds it.
import { join } from 'node:path'
import { requireActiveRun, requireOwnPlan } from '../build/context.js'
import { lastReserved, type ReservedOutput, runReserved } from '../build/reserved.js'
import { checkTimeoutMs, detectOrRefuse, requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { during } from '../cli/progress.js'
import { boundCommand } from '../integrations/project-runner.js'
import { isOwnTerminal } from '../run/guard.js'
import { headCommit } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import { openReserved, RESERVED_RULES, reservedFolder } from '../state/reserved.js'
import { findRun, listRuns, noRunNamed } from '../state/runs.js'
import { RESERVED_TEMPLATE, readReserved } from './reserved.js'

export const RESERVE_USAGE = 'wl plan reserve <slug> [--check | --last] [--json]'

const TODAY = { passed: 'passes', failed: 'fails', 'no answer': 'no answer' } as const
const SAYS = {
  fails: ['✓', 'fails today, so it needs the change'],
  passes: ['-', 'passes today, so it only protects what works'],
  'no answer': ['?', 'no answer'],
} as const

const NOT_SECRET =
  'They are not secret on this machine: a turn that builds can read what you can. In an environment of its own it cannot, and wl config apply agent-docker sets one up.'

function lastLines({ at, tree, results }: ReservedOutput): string[] {
  return [
    `Run at ${at} on ${tree ? 'the files of the change' : 'the code of today'}.`,
    ...results.flatMap(({ rule, commands, status, reason, output }) => [
      '',
      `${status === 'passed' ? '✓' : status === 'failed' ? '✗' : '?'} ${rule}: ${status}${reason ? `, because ${reason}` : ''}`,
      ...commands.map((command) => `  ${command}`),
      ...(output ? output.split('\n').map((line) => `    ${line}`) : []),
    ]),
  ]
}

export async function reservePlan(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { check: { type: 'boolean' }, last: { type: 'boolean' }, json: { type: 'boolean' } },
    RESERVE_USAGE,
    true,
  )
  const slug = positionals[0]
  if (!slug || positionals.length > 1) throw usageError('Name one plan.', RESERVE_USAGE)
  if (values.check && values.last)
    throw usageError('Choose --check or --last, and not both.', RESERVE_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = findRun(store, root, slug)
  if (run?.kind !== 'change')
    throw noRunNamed(slug, {
      what: 'plan of a change *',
      next: `wl plan start ${slug} "<idea>"`,
      among: listRuns(store, { repo: root }).filter(({ kind }) => kind === 'change'),
    })
  requireActiveRun(run)
  requireOwnPlan(run)
  if (!isOwnTerminal(io.env))
    throw new CliError(
      'Reserved checks are only for the person, because this session can be the one that builds.',
      EXIT.refused,
      `ask the person to run wl plan reserve ${slug} in their own terminal.`,
    )
  const created = openReserved(store, run.id, RESERVED_TEMPLATE(slug))
  const folder = reservedFolder(store, run.id)
  const reserved = readReserved(store, run.id)
  const approved = reserved.hash === (run.reserved?.hash ?? null)
  const about = {
    ...{ run: run.id, slug, folder, file: join(folder, RESERVED_RULES) },
    ...(created ? { created: true as const } : {}),
    rules: reserved.rules.map(({ text }) => text),
    problems: reserved.problems,
    approved,
  }
  if (values.last) {
    const last = lastReserved(store, run.id)
    if (values.json) printJson(io, 'wholeloop/plan-reserve@1', { ...about, last })
    else
      io.out(
        last
          ? lastLines(last).join('\n')
          : `The reserved checks of ${slug} have not run yet. wl plan reserve ${slug} --check runs them on the code of today.`,
      )
    return EXIT.ok
  }
  const next = !reserved.rules.length
    ? `Write them there, and run wl plan reserve ${slug} --check.`
    : approved
      ? null
      : run.specHash
        ? `Next: wl plan check ${slug} shows what changed, and wl plan approve ${slug} approves it.`
        : values.check
          ? `They are approved with the plan: wl plan approve ${slug}.`
          : `Next: wl plan reserve ${slug} --check runs them on the code of today.`
  if (values.check) {
    if (reserved.problems.length)
      throw new CliError(
        ['Some rules cannot be read:', ...reserved.problems.map((line) => `- ${line}`)].join('\n'),
        EXIT.negative,
        `correct them in ${about.file}, and run wl plan reserve ${slug} --check again.`,
      )
    if (!reserved.rules.length)
      throw new CliError(
        `${slug} has no reserved checks yet.`,
        EXIT.negative,
        `write them in ${about.file}.`,
      )
    // What a build changed is not the code of today, so a build that started counts from its base.
    const commit = run.base ?? headCommit(root)
    const results = await during(io.live, 'reserved checks', () =>
      runReserved(
        { root, store, run },
        { commit },
        {
          cwd: root,
          env: io.env,
          timeoutMs: checkTimeoutMs(detectOrRefuse(root), {}),
        },
      ),
    )
    const today = results.map(({ rule, status, reason }) => ({
      rule,
      status: TODAY[status],
      ...(reason ? { reason } : {}),
    }))
    const silent = today.some(({ status }) => status === 'no answer')
    if (values.json)
      printJson(io, 'wholeloop/plan-reserve@1', { ...about, today, ...(next ? { next } : {}) })
    else
      io.out(
        [
          ...today.map(({ rule, status, reason }) => {
            const [mark, words] = SAYS[status]
            return `  ${mark} ${rule}: ${words}${reason ? `, because ${reason}` : ''}`
          }),
          `What they printed: wl plan reserve ${slug} --last`,
          ...(next ? [next] : []),
        ].join('\n'),
      )
    return silent ? EXIT.negative : EXIT.ok
  }
  const open = created && !boundCommand('run.agent', root, io.env).source
  if (values.json)
    printJson(io, 'wholeloop/plan-reserve@1', { ...about, ...(next ? { next } : {}) })
  else
    io.out(
      [
        `Reserved checks of ${slug}: ${folder}`,
        `  ${RESERVED_RULES}   the rules, with the command that checks each one`,
        ...reserved.rules.map(({ text }) => `  - ${text}`),
        ...reserved.problems.map((line) => `  ! ${line}`),
        ...(next ? [next] : []),
        'Whoever builds this change is never told what they are. It only learns the rule that failed.',
        ...(open ? [NOT_SECRET] : []),
      ].join('\n'),
    )
  return EXIT.ok
}
