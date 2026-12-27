// Why the factory takes nothing new (#549). A task that stops for a problem of the project would be
// followed by the next one with the same end, so the intake looks at the project first and waits. What
// is already open goes on, and wl never repairs the base by itself.

import { AgentEnvironmentError, agentEnvironment } from '../agent/environment.js'
import { sameChecks } from '../build/baseline.js'
import { rememberTests } from '../build/how-checked.js'
import { startPoint } from '../build/start-point.js'
import { detectChecks } from '../check/detect.js'
import type { intakePause } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { GuideProblem, pickGuide } from '../guides/give.js'
import { sha256 } from '../install/files.js'
import { projectRunner } from '../integrations/project-runner.js'
import { requireIsolation } from '../policy/isolation.js'
import type { Policy } from '../policy/policy.js'
import { outside, underGrant } from '../policy/variables.js'
import { choicesFor } from '../run/choice.js'
import { currentChoices } from '../run/clients.js'
import { type ProjectProblem, projectStops } from '../run/project-problem.js'
import { signInOf } from '../service/signin.js'
import { trySetup } from '../setup/trial.js'
import { CliError } from '../shared/errors.js'
import { defaultBranch, fetchBranch, git, revision, treeOf } from '../shared/git.js'
import { andList } from '../shared/text.js'
import { readFactory } from '../state/factory.js'
import { type CheckedBase, readIntake, saveIntake } from '../state/intake.js'
import type { RunState } from '../state/run-state.js'
import { latestBaseline, listRuns } from '../state/runs.js'
import { readRun } from '../state/store.js'
import { harmPause } from './after-ready.js'
import { takenByFactory } from './escalation.js'
import type { Factory } from './pass.js'
import { factoryPreference } from './settings.js'
import { factoryClients } from './work.js'

export type Pause = Value<typeof intakePause>
type Found = Omit<Pause, 'since'>
type Stop = NonNullable<NonNullable<RunState['headless']>['stop']>

/** A base can fail for something that passes, such as a service of its tests. No turn is spent. */
const LOOK_AGAIN_MS = 60 * 60_000
const OVER = ['dropped', 'closed']
const LAST_WORDS = ['headless.started', 'headless.stopped', 'factory.stopped']

const iso = (at: number) => new Date(at).toISOString()

/** Whether two causes are the same problem, so that its time and its notice go on. */
export const samePause = (a: Found | undefined, b: Found | undefined) =>
  a?.kind === b?.kind && a?.client === b?.client && a?.environment === b?.environment

/** What is particular to one task goes, so that two of them can be compared. */
function causeOf(stop: Stop, slug: string): string | undefined {
  if (stop.reason === 'endpoint' || stop.project || stop.resumes) return undefined
  const [line = ''] = stop.message.replaceAll(slug, '').split('\n')
  // A question or a decision belongs to its task, whatever the words that wl asks it with.
  if (stop.reason === 'person' && !/ended without the required/.test(line)) return undefined
  if (stop.reason === 'limit' || stop.reason === 'timeout') return stop.reason
  return `${stop.reason} ${line.toLowerCase().replace(/[0-9a-f]{7,}|\d+/g, '#')}`
}

/** The last tasks in a row that stopped for one cause, once there are enough of them. */
function repeated(runs: readonly RunState[], store: string, enough: number, after: string) {
  const row: { slug: string; at: string; cause?: string | undefined; stop: Stop }[] = []
  for (const run of runs) {
    // An attempt that brought no gain ended as it should, and its goal has a limit of its own for that.
    if (run.goalOf && run.phase === 'dropped') continue
    const last = readRun(store, run.id)
      .filter(({ type }) => LAST_WORDS.includes(type))
      .at(-1)
    // A run that is being worked on, or that somebody let go on, has not said its last word.
    if (last?.type !== 'headless.stopped' && last?.type !== 'factory.stopped') continue
    if (last.at <= after || last.stop.resumes) continue
    row.push({
      slug: run.slug,
      at: last.at,
      cause: causeOf(last.stop, run.slug),
      stop: last.stop,
    })
  }
  row.sort((a, b) => b.at.localeCompare(a.at))
  const [first] = row
  const same = row.slice(0, enough)
  return first?.cause && same.length === enough && same.every(({ cause }) => cause === first.cause)
    ? { stop: first.stop, slugs: same.map(({ slug }) => slug) }
    : undefined
}

const mentions = (root: string, name: string) => {
  try {
    return Boolean(git(root, ['grep', '-l', '--word-regexp', '--fixed-strings', '-e', name]))
  } catch {
    return false
  }
}

/** The names that a base may miss: those that the project mentions, or all when it mentions none. */
function leftOutLine(root: string, env: NodeJS.ProcessEnv, names: readonly string[]): string {
  const { credentials, others } = outside(env, names)
  const out = [...credentials, ...others]
  const named = out.filter((name) => mentions(root, name))
  return named.length
    ? `The project names ${andList(named)}, which ${named.length === 1 ? 'stays' : 'stay'} out.`
    : `These stay out: ${out.join(', ')}.`
}

/** What a client that cannot work leaves the factory waiting for. */
function clientPause({ kind, client, until }: ProjectProblem, next: string | undefined): Found {
  const again = next ? `It tries again at ${next}.` : 'It goes on once that is solved.'
  const words = {
    'sign-in': [`${client} has no sign-in that works.`, `Sign in to ${client}. ${again}`],
    limit: [
      `${client} reached the limit of its account.`,
      until && next ? `It goes on at ${next}.` : again,
    ],
    service: [`The service of ${client} does not answer.`, again],
    base: ['', ''],
  }[kind]
  return {
    kind,
    message: words[0] ?? '',
    next: words[1] ?? '',
    ...(client ? { client } : {}),
    ...(next ? { until: next } : {}),
  }
}

/** One for each watch or pass, because it remembers which clients said that they are signed in. */
export function openIntake(factory: Factory) {
  const { root, store, io, notes } = factory
  const signedIn = new Map<string, { out: boolean; at: number }>()

  const outOf = async (client: string, now: number, grant: Policy) => {
    const known = signedIn.get(client)
    // Only a client that had no account is asked again, and once for each pass.
    if (known && (!known.out || known.at === now)) return known.out
    const { state } = await signInOf(client, root, underGrant(io, grant).env)
    signedIn.set(client, { out: state === 'signed out', at: now })
    return state === 'signed out'
  }

  const headOf = (grant: Policy) => {
    const name = grant.integration ?? defaultBranch(root)
    const start = startPoint(root, store, name, false)
    if (start !== name) return revision(root, start)
    return revision(root, `refs/heads/${name}`) ?? revision(root, `refs/remotes/origin/${name}`)
  }

  /** The runs that wait for the project, with what each one met and when it tries again. */
  const waiting = (runs: readonly RunState[]) =>
    runs.flatMap((run) => {
      const [last] = projectStops(readRun(store, run.id))
      return last && last.stop.project.kind !== 'base' ? [last.stop] : []
    })

  async function base(grant: Policy, now: number): Promise<Found | undefined> {
    if (grant.until === 'planned') return undefined
    const name = grant.integration ?? defaultBranch(root)
    // What a merge of the policy left on origin is where the next build starts.
    if (grant.merge) fetchBranch(root, name)
    const commit = headOf(grant)
    if (!commit) return undefined
    const { checks } = detectChecks(root)
    if (!checks.length) return undefined
    const runner = projectRunner(root, io.env)
    const { variables } = grant
    const given = underGrant(io, grant)
    const how = sha256(
      JSON.stringify([
        ...[checks, runner.location, runner.source],
        ...(variables ? [variables] : []),
      ]),
    )
    const tree = treeOf(root, commit)
    const kept = readIntake(store, root).base
    const known = kept?.commit === commit && kept.how === how ? kept : undefined
    const again = known ? Date.parse(known.at) + LOOK_AGAIN_MS : 0
    const failed = (checked: CheckedBase): Found => {
      const next = iso(Date.parse(checked.at) + LOOK_AGAIN_MS)
      return {
        kind: 'base',
        message: checked.leftOut
          ? `${checked.failing} passes on ${name} with every variable, and fails with the ones of the policy. ${checked.leftOut}`
          : checked.couldNotRun
            ? `${checked.failing} cannot run on ${name}: ${checked.couldNotRun}.`
            : `${checked.failing} fails on ${name}.`,
        next: checked.leftOut
          ? 'Add the ones that it needs with wl config set turn-env <name>, and grant the policy again.'
          : `It goes on when ${name} changes, and looks again at ${next}.`,
        until: next,
      }
    }
    if (known && (known.passed || now < again)) return known.passed ? undefined : failed(known)
    const built = latestBaseline(store, root, tree)
    if (built?.passed && sameChecks(built, checks, runner, given.env)) return undefined
    const stop = new AbortController()
    // The checks can take minutes, and a person who stops the factory does not wait for them.
    const watching = setInterval(() => {
      if (readFactory(store, root)?.phase !== 'running') stop.abort()
    }, 500)
    try {
      io.err(`Checking ${name} before anything new starts.`)
      const trial = await trySetup(root, given, stop.signal, () => {}, name, {
        commit,
        ran: (outcomes) => rememberTests(store, root, tree, outcomes),
      })
      if (stop.signal.aborted) return undefined
      const failing = [...(trial.setup ? [trial.setup] : []), ...trial.checks].find(
        ({ passed }) => !passed,
      )
      // With everything, only to tell a base that is broken from one that misses a variable.
      const whole =
        variables && !trial.passed
          ? await trySetup(root, io, stop.signal, () => {}, name, { commit })
          : trial
      if (stop.signal.aborted) return undefined
      const checked: CheckedBase = {
        ...{ commit, tree, how, passed: trial.passed, at: iso(now) },
        checks: trial.checks.map(({ name, command, passed }) => ({
          ...{ name, command, passed, location: runner.location },
          ...(runner.source ? { bindingSource: runner.source } : {}),
        })),
        ...(variables ? { variables } : {}),
        ...(trial.passed ? {} : { failing: failing?.command ?? 'The setup' }),
        ...(whole.passed && !trial.passed
          ? { leftOut: leftOutLine(root, io.env, variables ?? []) }
          : {}),
        ...(failing?.couldNotRun ? { couldNotRun: failing.couldNotRun } : {}),
      }
      saveIntake(store, root, { base: checked })
      return checked.passed ? undefined : failed(checked)
    } catch (error) {
      if (!(error instanceof CliError)) throw error
      // It could not be judged, so a task says it with its own words.
      notes.push(`${name} was not checked: ${error.message}`)
      return undefined
    } finally {
      clearInterval(watching)
    }
  }

  /** A guide that cannot be used would stop every task at its first step (#583). */
  function guides(grant: Policy, options: Factory['options']): Found | undefined {
    const { steps } = choicesFor({}, options, currentChoices(root, store, io.env, options))
    const base = headOf(grant)
    try {
      pickGuide({ root, store, env: io.env }, 'plan', { reader: steps.plan })
      if (grant.until !== 'planned')
        for (const reader of [steps.build, ...Object.values(steps.levels ?? {})])
          pickGuide({ root, store, env: io.env }, 'build', { reader, ...(base ? { base } : {}) })
      return undefined
    } catch (error) {
      if (!(error instanceof GuideProblem)) throw error
      return { kind: 'base', message: error.message, next: `It goes on after that: ${error.next}` }
    }
  }

  /** Why nothing new can start now, or what new work runs with when something can. */
  async function look(
    grant: Policy,
    now: number,
  ): Promise<{ paused: Found } | { paused?: undefined; options: Factory['options'] }> {
    const all = listRuns(store, { repo: root })
    const broke = harmPause(all, store, root)
    if (broke) return { paused: broke }
    const runs = all.filter((run) => takenByFactory(run) && !OVER.includes(run.phase))
    const stops = waiting(runs)
    const host = stops.find(({ project }) => !project.client)
    if (host)
      return {
        paused: {
          kind: host.project.kind,
          message: host.message.split('\n')[0] ?? host.message,
          next: `It tries again at ${host.resumes}.`,
          ...(host.project.environment ? { environment: host.project.environment } : {}),
          ...(host.resumes ? { until: host.resumes } : {}),
        },
      }
    if (grant.isolated) {
      const { env } = underGrant(io, grant)
      const clients = factoryClients(factory, grant)
      try {
        await requireIsolation({ root, store, env, clients }, now, true)
      } catch (error) {
        if (!(error instanceof AgentEnvironmentError)) throw error
        return {
          paused: {
            kind: 'service',
            environment: agentEnvironment(root, io.env)?.location ?? 'run.agent',
            message: error.message,
            next: 'Correct the environment. It goes on by itself once its limits hold.',
          },
        }
      }
    }
    const out = async (client: string): Promise<Found | undefined> => {
      const stop = stops.find(({ project }) => project.client === client)
      if (stop) return clientPause(stop.project, stop.resumes)
      return (await outOf(client, now, grant))
        ? clientPause({ kind: 'sign-in', client }, undefined)
        : undefined
    }
    const usable = async (options: Factory['options']) => {
      for (const client of factoryClients({ ...factory, options }, grant)) {
        const found = await out(client)
        if (found) return found
      }
      return undefined
    }
    let { options } = factory
    const missing = await usable(options)
    if (missing) {
      const others = factoryPreference(root, store, 'factory-fallback')
      let found: Factory['options'] | undefined
      for (const other of typeof others === 'string' ? others.split(',') : []) {
        const [client = '', ...model] = other.trim().split(':')
        const given = { client, ...(model.length ? { model: model.join(':') } : {}) }
        if (client && !(await usable(given))) {
          found = given
          break
        }
      }
      if (!found) return { paused: missing }
      options = found
      notes.push(`${missing.message} New tasks use ${found.client} until then.`)
    }
    const enough = factoryPreference(root, store, 'factory-pause-after')
    const row =
      typeof enough === 'number' &&
      repeated(runs, store, enough, readIntake(store, root).after ?? '')
    if (row)
      return {
        paused: {
          kind: 'repeated',
          message: `The last ${row.slugs.length} tasks stopped for the same cause (${andList(row.slugs)}): ${row.stop.message.split('\n')[0]}`,
          next: 'Answer one of them, or solve it and go on with wl factory start.',
        },
      }
    const unusable = guides(grant, options)
    if (unusable) return { paused: unusable }
    const failing = await base(grant, now)
    return failing ? { paused: failing } : { options }
  }

  return { look, base }
}

/**
 * The pause to record. One that goes on keeps the moment it began, and whether the person heard of
 * it.
 */
export const pausedNow = (found: Found, before: Pause | undefined, now: number): Pause => ({
  ...found,
  since: before && samePause(before, found) ? before.since : iso(now),
})
