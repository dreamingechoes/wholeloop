// Reads the records of every project once and tells them as one object (#600). It changes no record, and
// what goes wrong with one piece of work or one project stays there.
import { existsSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { skillInvoker } from '../agent/skill.js'
import { patienceOf } from '../goal/settings.js'
import { hostFor } from '../hosts/index.js'
import { addCheckpointProgress, checkpointPlan } from '../learn/checkpoints.js'
import { successIn } from '../learn/decision-due.js'
import { writtenFile } from '../plan/document.js'
import { scopeRuns } from '../plan/initiative.js'
import { reservedResults } from '../plan/reserved.js'
import { HEADLESS, policySummary, usageFor } from '../policy/policy.js'
import { withInterruption } from '../run/interruption.js'
import type { RunEvent } from '../state/events.js'
import type { GoalState } from '../state/goals.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { type InvalidEvent, readRepos, readRunFile } from '../state/store.js'
import { attentionOf, GROUPS, type Group } from '../status/attention.js'
import { actionsBySlug, type NextAction } from '../status/next.js'
import { inOrder, type StatusRun, statusRuns } from '../status/runs.js'
import { costsOf } from './costs.js'
import { entryOf, titleOf } from './entry.js'
import { factoryOf } from './factory.js'
import { goalOf } from './goals.js'
import type { ViewReport, ViewResult, ViewWork } from './report.js'
import { resultOf } from './results.js'
import type { Allowed } from './stopped.js'

/** The name of each folder, with the one above it when two projects share a name. */
function projectNames(paths: readonly string[]): Map<string, string> {
  const names = paths.map((path) => basename(path))
  return new Map(
    paths.map((path, index) => {
      const name = names[index] ?? path
      return [
        path,
        names.filter((other) => other === name).length > 1
          ? `${basename(dirname(path))}/${name}`
          : name,
      ]
    }),
  )
}

/** The groups in their order, the same order inside each one, and every scope under its initiative. */
function arranged(runs: readonly StatusRun[], groupOf: (run: StatusRun) => Group): StatusRun[] {
  const sorted = [...runs].sort(inOrder)
  const scopes = new Map(
    sorted.map((run) => [
      run.id,
      scopeRuns(run as RunState, runs as RunState[]).flatMap(
        ({ run: scope }) => sorted.find(({ id }) => id === scope?.id) ?? [],
      ),
    ]),
  )
  const inside = new Set([...scopes.values()].flat())
  return (Object.keys(GROUPS) as Group[]).flatMap((group) =>
    sorted
      .filter((run) => !inside.has(run) && groupOf(run) === group)
      .flatMap((run) => [run, ...(scopes.get(run.id) ?? [])]),
  )
}

/** The work of every project, for the page and for `wl view --json`. */
export function readView(env: NodeJS.ProcessEnv, now: number, patience?: number): ViewReport {
  const store = storeRoot(env)
  const events = new Map<string, RunEvent[]>()
  const invalidEvents: InvalidEvent[] = []
  const unreadable: { run: string; problem: string }[] = []
  const goals: GoalState[] = []
  const recorded = addCheckpointProgress(
    store,
    listRuns(store, { events, invalidEvents, unreadable, goals }),
  )
  const states = new Map(recorded.map((run) => [run.id, run]))
  const hasSuccess = successIn(store)
  const shown = statusRuns(recorded, existsSync, hasSuccess).filter(({ replaced }) => !replaced)
  const work: ViewWork[] = []
  const results: ViewResult[] = []
  const attention = new Map(
    shown.map((run) => {
      const now = withInterruption(store, run)
      return [run.id, { run: now, ...attentionOf(now, events.get(run.id) ?? []) }]
    }),
  )
  const groupOf = (run: StatusRun) => attention.get(run.id)?.group ?? 'other'
  const ordered = arranged(shown, groupOf)
  const withEvents = (run: RunState) => ({ run, events: events.get(run.id) ?? [] })
  const costs = costsOf(
    store,
    // Replaced runs come last: nobody sees them, and their events mark where the others end.
    [
      ...ordered.flatMap(({ id }) => states.get(id) ?? []),
      ...recorded.filter(({ id }) => !attention.has(id)),
    ].map(withEvents),
    env,
    now,
    patience,
  )
  const repos = [
    ...new Set([...shown.map(({ repo }) => repo), ...readRepos(store).map(({ path }) => path)]),
  ]
    // A project that nobody works on and is not there has nothing to show.
    .filter((path) => existsSync(path) || shown.some(({ repo }) => repo === path))
    .sort((a, b) => basename(a).localeCompare(basename(b)))
  const names = projectNames(repos)
  const projects = new Map(
    repos.map((repo) => {
      const runs = recorded.filter((run) => run.repo === repo)
      const invoke = skillInvoker(env, repo)
      let request = 'pull request'
      let next = new Map<string, NextAction>()
      try {
        request = hostFor(repo, env).change
      } catch {
        // Settings that cannot be read only change what a pull request is called.
      }
      try {
        next = actionsBySlug(runs, hasSuccess, invoke, request)
      } catch {
        // Each entry still says where its work is.
      }
      return [repo, { name: names.get(repo) ?? repo, runs, invoke, request, next }]
    }),
  )
  const granted = new Map<string, Allowed>()
  const allowedIn = (root: string): Allowed => {
    const known = granted.get(root)
    if (known) return known
    let summary: Pick<Allowed, 'policy' | 'active'> = { policy: null, active: false }
    try {
      summary = policySummary(store, root, now)
    } catch {
      // The page of the factory says that it cannot be read.
    }
    const allowed: Allowed = {
      policy: summary.policy,
      active: summary.active,
      usage: (run) => {
        try {
          return summary.policy && usageFor(summary.policy, store, env, run, now)
        } catch {
          return null
        }
      },
    }
    granted.set(root, allowed)
    return allowed
  }
  for (const { id } of ordered) {
    const state = states.get(id)
    const seen = attention.get(id)
    const project = state && projects.get(state.repo)
    if (!state || !seen || !project) continue
    try {
      const log = events.get(id) ?? []
      const document = readRunFile(store, id, writtenFile(state)) ?? ''
      const { run, ...standing } = seen
      work.push(
        entryOf({
          ...{ run, state, project: project.name, runs: project.runs, events: log, document },
          ...{ attention: standing, next: project.next.get(state.slug) },
          ...{ invoke: project.invoke, request: project.request },
          reserved: reservedResults(store, state).filter(
            // A turn that builds can open this too, and only learns what failed.
            ({ passed }) => !passed || !env[HEADLESS],
          ),
          cost: costs.get(id) ?? { state: 'unknown', steps: [] },
          ...{ allowed: allowedIn(state.repo), store, env },
          invalid: invalidEvents.filter(({ run }) => run === id).map(({ line }) => line),
        }),
      )
      const result = resultOf(state, {
        project: project.name,
        title: titleOf(state, log, document),
        plan: checkpointPlan(store, state).plan.metrics,
      })
      if (result) results.push(result)
    } catch (error) {
      unreadable.push({ run: id, problem: error instanceof Error ? error.message : String(error) })
    }
  }
  const needing = (name: string) =>
    work.filter(
      ({ project, group }) => project === name && (group === 'waiting' || group === 'stopped'),
    ).length
  const listed = repos.map((path) => {
    const name = names.get(path) ?? path
    return {
      name,
      path,
      needs: needing(name),
      ...(existsSync(path) ? {} : { missing: true as const }),
    }
  })
  const agreed = goals.flatMap((goal) => {
    const project = projects.get(goal.repo)
    if (!project) return []
    const titles = (run: RunState) =>
      titleOf(run, events.get(run.id) ?? [], readRunFile(store, run.id, writtenFile(run)) ?? '')
    const patience = patienceOf(goal.repo)
    const { name, runs } = project
    return goalOf(goal, { project: name, runs, now, patience, titleOf: titles }) ?? []
  })
  return {
    readAt: new Date(now).toISOString(),
    needs: listed.reduce((sum, { needs }) => sum + needs, 0),
    projects: listed,
    work,
    results,
    ...(agreed.length ? { goals: agreed } : {}),
    factory: repos.flatMap(
      (root) =>
        factoryOf(
          { root, store },
          names.get(root) ?? root,
          (projects.get(root)?.runs ?? []).map(withEvents),
          env,
          now,
        ) ?? [],
    ),
    ...(unreadable.length ? { unreadable } : {}),
  }
}
