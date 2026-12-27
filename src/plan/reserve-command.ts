// wl plan reserve: a person adds checks to a plan that whoever builds it never receives (#682). It works
// only in their own terminal, because the session that helps with a plan is often the one that builds it.
import { join } from 'node:path'
import { loadRun, type RunContext, requireActiveRun, requireOwnPlan } from '../build/context.js'
import { lastReserved, type ReservedOutput, runReserved } from '../build/reserved.js'
import { workingTree } from '../build/tree.js'
import { checkTimeoutMs, detectOrRefuse } from '../check/report.js'
import { boundCommand } from '../integrations/project-runner.js'
import { choiceName } from '../run/choice.js'
import { ownTerminal } from '../run/guard.js'
import { leftOut, reserveForPerson } from '../run/reserve.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { headCommit } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { during } from '../shared/progress.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { openReserved, RESERVED_RULES, reservedFolder } from '../state/reserved.js'
import { checkedTree, type RunState } from '../state/run-state.js'
import { findRun, listRuns, noRunNamed } from '../state/runs.js'
import { appendEvent } from '../state/store.js'
import {
  RESERVED_TEMPLATE,
  readReserved,
  reservedMoved,
  reservedStands,
  telling,
} from './reserved.js'

export const RESERVE_USAGE =
  'wl plan reserve <slug> [--write | --check | --last | --more | --accept "<why>"] [--json]'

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

const refuse = (message: string, next: string): never => {
  throw new CliError(message, EXIT.refused, next)
}

function requireSent({ slug, reserved, lastCheck }: RunState): void {
  if (!lastCheck?.reserved?.failed.length || lastCheck.passed || !reserved)
    refuse(
      `No reserved check holds ${slug} back.`,
      `wl plan reserve ${slug} shows them with what each one did.`,
    )
}

/** What the person takes is what they saw: the files that everything else passed on. */
function requireAcceptable({ store, run, work }: RunContext): void {
  requireSent(run)
  const { slug, lastCheck } = run
  if (!reservedStands(store, run)) {
    const { message, next } = reservedMoved(slug)
    refuse(message, next)
  }
  if (run.goalOf)
    refuse(
      `${slug} is an attempt of a goal, and what it gives is measured only after its reserved checks.`,
      `correct the rule, or let the builder go on with wl plan reserve ${slug} --more.`,
    )
  if (!lastCheck || !checkedTree(lastCheck, workingTree(work)))
    refuse(
      `The files of ${slug} changed after the check that you would accept.`,
      `let the builder go on with wl plan reserve ${slug} --more.`,
    )
}

/**
 * `wl plan reserve`: write, try or accept the checks that the builder will not see. Refuses inside
 * the session of a client, which could be the one that builds.
 */
export async function reservePlan(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    {
      write: { type: 'boolean' },
      check: { type: 'boolean' },
      last: { type: 'boolean' },
      more: { type: 'boolean' },
      accept: { type: 'string' },
      json: { type: 'boolean' },
    },
    RESERVE_USAGE,
    true,
  )
  const slug = positionals[0]
  if (!slug || positionals.length > 1) throw usageError('Name one plan.', RESERVE_USAGE)
  const accept = values.accept?.trim()
  if (
    [values.write, values.check, values.last, values.more, values.accept !== undefined].filter(
      Boolean,
    ).length > 1
  )
    throw usageError('Choose one of --write, --check, --last, --more and --accept.', RESERVE_USAGE)
  if (values.accept !== undefined && (!accept || accept.includes('\n')))
    throw usageError('--accept needs your reason in one quoted line.', RESERVE_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  let run = findRun(store, root, slug)
  if (run?.kind !== 'change')
    throw noRunNamed(slug, {
      what: 'plan of a change *',
      next: `wl plan start ${slug} "<idea>"`,
      among: listRuns(store, { repo: root }).filter(({ kind }) => kind === 'change'),
    })
  requireActiveRun(run)
  requireOwnPlan(run)
  ownTerminal(io, 'no reserved check was opened', {
    session:
      'Reserved checks are only for the person, because this session can be the one that builds.',
    next: `ask the person to run wl plan reserve ${slug} in their own terminal.`,
  })
  const created = openReserved(store, run.id, RESERVED_TEMPLATE(slug))
  const folder = reservedFolder(store, run.id)
  if (values.write) {
    const { rules, problems } = readReserved(store, run.id)
    if (rules.length || problems.length)
      refuse(
        `${slug} has reserved checks already.`,
        `edit them in ${join(folder, RESERVED_RULES)}, or remove its rules to ask for others.`,
      )
    if (run.commit)
      refuse(
        `${slug} is already committed.`,
        'reserved checks belong to a change before its build.',
      )
    await reserveForPerson({ root, store, run }, io)
    run = findRun(store, root, slug) ?? run
  }
  const reserved = readReserved(store, run.id)
  const told = run.reserved?.told ?? []
  const warnings = telling(store, run.id, reserved)
  const approved = reserved.hash === (run.reserved?.hash ?? null)
  const written = run.reservedWritten && {
    writer: run.reservedWritten.writer,
    left: leftOut(store, run.id),
  }
  const about = {
    ...{ run: run.id, slug, folder, file: join(folder, RESERVED_RULES) },
    ...(created ? { created: true as const } : {}),
    rules: reserved.rules.map(({ text }) => text),
    problems: reserved.problems,
    approved,
    ...(told.length ? { told: told.map(({ rule, times }) => ({ rule, times })) } : {}),
    ...(warnings.length ? { warnings } : {}),
    ...(written ? { written } : {}),
  }
  if (values.more || accept) {
    const context = loadRun(io, slug, RESERVE_USAGE)
    if (values.more) requireSent(run)
    else requireAcceptable(context)
    appendEvent(
      store,
      run.id,
      root,
      accept
        ? { type: 'reserved.accepted', tree: workingTree(context.work), note: accept }
        : { type: 'reserved.extended' },
    )
    const next =
      values.more && run.phase === 'blocked'
        ? `it has no attempts left. Give it more with wl build start ${slug} --limit ${run.attempts + 2}.`
        : `wl run ${slug} goes on with it, and so does the session that builds it.`
    if (values.json)
      printJson(io, 'wholeloop/plan-reserve@1', {
        ...{ ...about, ...(accept ? { accepted: accept } : { extended: true as const }), next },
      })
    else
      io.out(
        `${accept ? `You took the change with what failed: ${run.lastCheck?.reserved?.failed.join('; ')}. The pull request says it with your reason.` : 'The builder can go on with it.'}\nNext: ${next}`,
      )
    return EXIT.ok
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
          ...warnings.map(
            (line) => `  ! ${line} The builder reads the rule, so say it without that.`,
          ),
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
        ...reserved.rules.map(({ text }) => {
          const times = told.find(({ rule }) => rule === text)?.times
          return `  - ${text}${times ? `   sent the change back ${times === 1 ? 'once' : `${times} times`}` : ''}`
        }),
        ...reserved.problems.map((line) => `  ! ${line}`),
        ...(written
          ? [
              `${choiceName(written.writer)} ${run.reservedWritten?.count ? 'wrote them' : 'was asked for some, and none was kept'}${run.reserved?.by ? ', and no person read them' : ''}.${written.left.length ? ' Left out:' : ''}`,
              ...written.left.map(({ rule, why }) => `  - ${rule}. ${why}`),
            ]
          : []),
        ...(next ? [next] : []),
        'Whoever builds this change is never told what they are. It only learns the rule that failed.',
        ...(open ? [NOT_SECRET] : []),
      ].join('\n'),
    )
  return EXIT.ok
}
