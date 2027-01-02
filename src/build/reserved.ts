// Runs the reserved checks of a plan on a clean copy of the files that were checked (#682). What they
// print is kept for the person and never returned to whoever builds: it would be the answer.
import { cpSync, existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { appSettings } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { couldNotRun } from '../check/missing.js'
import type { RunOptions } from '../check/run.js'
import type { Value } from '../contracts/schema.js'
import type { reservedCheck, reservedOutput } from '../contracts/shared.js'
import {
  ProjectEnvironmentError,
  projectRunner,
  runProjectCommand,
} from '../integrations/project-runner.js'
import type { Criterion } from '../plan/criteria.js'
import { type Reserved, readReserved } from '../plan/reserved.js'
import { headCommit } from '../shared/git.js'
import { HEADLESS } from '../shared/headless.js'
import { runCommand } from '../shared/process.js'
import { RESERVED, reservedFolder } from '../state/reserved.js'
import { readRunFile, writeRunFile } from '../state/store.js'
import { type AppStart, startApp } from './app.js'
import type { RunContext } from './context.js'
import { commandEnv } from './criteria.js'
import { inCopy } from './sensitivity-trial.js'

export type ReservedOutput = Value<typeof reservedOutput>
type Seen = Value<typeof reservedCheck>
type Result = ReservedOutput['results'][number]
type Outcome = Pick<Result, 'status' | 'reason' | 'output'>

const LAST = 'reserved-last.json'
/** Enough to see why it failed, and never a whole log. */
const KEPT = 4000

/** What the reserved checks printed the last time. Only a person can see it. */
export const lastReserved = (store: string, run: string): ReservedOutput | null =>
  JSON.parse(readRunFile(store, run, LAST) ?? 'null')

const tail = (output: string) => output.trimEnd().slice(-KEPT)

/** A file of the change with the same name would be run instead of the person's, or lost. */
const taken = (checkout: string, { files }: Reserved) =>
  files.find(({ path }) => lstatSync(join(checkout, RESERVED, path), { throwIfNoEntry: false }))

/** The files of `reserved/` that a command names and nobody wrote. */
function absent(command: string, checkout: string): string | undefined {
  return [...command.matchAll(/(?:^|[\s"'=/])(reserved\/[\w./-]*\w)/g)]
    .flatMap(([, path]) => path ?? [])
    .find((path) => !existsSync(join(checkout, path)))
}

/** A missing program or a timeout is not evidence that a command found a defect. */
function outcomeOf(
  result: Awaited<ReturnType<typeof runCommand>>,
  command: string,
  checkout: string,
  seconds: number,
): Outcome {
  const output = tail(result.output)
  if (result.exitCode === 0 && !result.timedOut) return { status: 'passed', output }
  const missing = absent(command, checkout)
  const reason = result.timedOut
    ? `it did not end in ${seconds} seconds`
    : (couldNotRun(result.exitCode, result.output) ?? (missing ? `${missing} is not there` : null))
  return reason ? { status: 'no answer', reason, output } : { status: 'failed', output }
}

/** Run a proposed command through the same project boundary and failure classification as a reserved check. */
export async function tryCommand(
  command: string,
  checkout: string,
  env: NodeJS.ProcessEnv,
  options: RunOptions,
) {
  const project = options.project ?? projectRunner(options.cwd, options.env)
  const result = await runProjectCommand(
    command,
    { cwd: checkout, env: commandEnv(env), timeoutMs: options.timeoutMs },
    project,
  )
  return {
    ...outcomeOf(result, command, checkout, Math.round(options.timeoutMs / 1000)),
    exit: result.exitCode,
  }
}

/**
 * The result of each rule on the files of a tree, or on those of a commit. One that gives no answer is
 * never a pass, and it says nothing about the change either.
 */
export async function runReserved(
  { root, store, run }: Pick<RunContext, 'root' | 'store' | 'run'>,
  { commit, tree }: { commit: string; tree?: string },
  options: RunOptions,
): Promise<Result[]> {
  const reserved = readReserved(store, run.id)
  const project = options.project ?? projectRunner(options.cwd, options.env)
  const seconds = Math.round(options.timeoutMs / 1000)
  let done: Result[] | { reason: string }
  try {
    done = await inCopy(
      root,
      commit,
      'copy',
      (git) => {
        if (tree) git(['read-tree', '--reset', '-u', tree])
      },
      { ...options, project },
      async (checkout, env) => {
        const other = taken(checkout, reserved)
        if (other)
          return {
            reason: `the repository has its own ${RESERVED}/${other.path}. Give yours another name`,
          }
        cpSync(reservedFolder(store, run.id), join(checkout, RESERVED), {
          recursive: true,
          dereference: true,
        })
        const session: { started?: Promise<AppStart> } = {}
        const app = () => {
          const settings = appSettings(readConfig(checkout))
          if (project.source)
            return {
              reason: `app commands run only on this machine, and run.project is bound to ${project.location}`,
              output: '',
            }
          if (!settings) return { reason: 'no app-start is set', output: '' }
          session.started ??= startApp(settings, { cwd: checkout, env: commandEnv(env) })
          return session.started
        }
        const one = async (check: Criterion['checks'][number]): Promise<Outcome> => {
          if (check.kind !== 'command' && check.kind !== 'app')
            return { status: 'no answer', reason: 'wl cannot run it', output: '' }
          const started = check.kind === 'app' ? await app() : null
          if (started && 'reason' in started)
            return {
              status: 'no answer',
              reason: `the app did not start: ${started.reason}`,
              output: tail(started.output),
            }
          if (!started) return tryCommand(check.command, checkout, env, { ...options, project })
          const given = { cwd: checkout, env: commandEnv(env), timeoutMs: options.timeoutMs }
          const result = await runCommand(check.command, {
            ...given,
            env: { ...given.env, WHOLELOOP_APP_URL: started.app.url },
            records: { command: check.command, run: env[HEADLESS] },
          })

          return outcomeOf(result, check.command, checkout, seconds)
        }
        try {
          const results: Result[] = []
          for (const rule of reserved.rules) {
            const outcomes: Outcome[] = []
            for (const check of rule.checks) outcomes.push(await one(check))
            const worst =
              outcomes.find(({ status }) => status === 'failed') ??
              outcomes.find(({ status }) => status === 'no answer') ??
              outcomes.at(-1)
            results.push({
              rule: rule.text,
              commands: rule.checks.flatMap((check) => ('command' in check ? [check.command] : [])),
              ...(worst ?? { status: 'no answer', output: '' }),
            })
          }
          return results
        } finally {
          const running = await session.started
          if (running && 'app' in running) await running.app.stop()
        }
      },
    )
  } catch (error) {
    // The wrapper prints what it was asked to run, so only its reason goes on.
    if (error instanceof ProjectEnvironmentError)
      throw new ProjectEnvironmentError(
        error.message.split('\n')[0] ?? error.message,
        error.code,
        error.next,
      )
    throw error
  }
  const results = Array.isArray(done)
    ? done
    : reserved.rules.map(
        ({ text, checks }): Result => ({
          rule: text,
          commands: checks.flatMap((check) => ('command' in check ? [check.command] : [])),
          ...{ status: 'no answer', reason: done.reason, output: '' },
        }),
      )
  const kept: ReservedOutput = { at: new Date().toISOString(), ...(tree ? { tree } : {}), results }
  writeRunFile(store, run.id, LAST, `${JSON.stringify(kept, null, 2)}\n`)
  return results
}

/** What an attempt records of them, or why they say nothing about it. */
export async function checkReserved(
  context: RunContext,
  tree: string,
  options: RunOptions,
): Promise<{ unable: { name: string; reason: string } } | { seen: Seen } | null> {
  const { run, work } = context
  if (!run.reserved) return null
  const results = await runReserved(context, { commit: headCommit(work), tree }, options)
  const failed = results.filter(({ status }) => status === 'failed').map(({ rule }) => rule)
  const silent = results.filter(({ status }) => status === 'no answer').length
  // A rule that failed is an answer, whatever happened with the others.
  if (silent && !failed.length)
    return {
      unable: {
        name: 'the reserved checks',
        // Its reason can name a file or a program of the person, so only they read it.
        reason: `${silent} of ${results.length} had no answer. The person sees why with wl plan reserve ${run.slug} --last`,
      },
    }
  return { seen: { hash: run.reserved.hash, count: results.length, failed } }
}
