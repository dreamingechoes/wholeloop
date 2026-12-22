// wl status: where every piece of work is. Its JSON form is the stable interface for skills,
// scripts and a future desktop app, so fields are only ever added (#17).

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { missingSessionAdapter } from '../cli/session.js'
import { defaultSkillInvoker, type SkillInvoker, skillInvoker } from '../cli/skill.js'
import { personCheckLines } from '../confirm/evidence.js'
import { escalationsOf, openRuns, parkedLines, watchLines } from '../factory/escalation.js'
import { hostFor } from '../hosts/index.js'
import { addCheckpointProgress, checkpointStanding } from '../learn/checkpoints.js'
import { initiativeComplete, needs, problemDone, sliceOf, sliceRuns } from '../plan/initiative.js'
import { decisionLine } from '../policy/decision.js'
import { policySummary } from '../policy/policy.js'
import { conflictingRuns } from '../pr/conflicts.js'
import { rolloutLine } from '../rollout/state.js'
import { interruptionLine, withInterruption } from '../run/interruption.js'
import { count } from '../shared/count.js'
import { mainRoot } from '../shared/git.js'
import { factoryStanding, unownedLock } from './factory.js'
import { leftoverWorktrees, statusLeftoverLine } from './leftover-worktrees.js'
import { storeRoot } from './location.js'
import type { Phase, RunState } from './project.js'
import { listRuns } from './runs.js'
import { type InvalidEvent, invalidEventLine } from './store.js'

const USAGE = 'wl status [--all] [--json]'

export type StatusPhase = Phase | 'missing' | 'done'
export type StatusRun = Omit<RunState, 'phase'> & {
  phase: StatusPhase
  replaced?: true
  /** The pull request conflicts with its base, as gh reported it (#247). */
  conflicting?: true
  sessionReason?: string
}

export function statusRuns(runs: RunState[], exists: (path: string) => boolean): StatusRun[] {
  // Match slug lookup within each repository. Across repositories the same slug is separate work.
  const key = (run: RunState) => `${run.repo}\0${run.slug}`
  const latest = new Map<string, RunState>()
  for (const run of runs) {
    const current = latest.get(key(run))
    if (!current || current.updatedAt < run.updatedAt) latest.set(key(run), run)
  }
  return runs.map((run) => {
    const phase: StatusPhase = !exists(run.repo)
      ? 'missing'
      : initiativeComplete(run, runs) || problemDone(run, runs)
        ? 'done'
        : run.phase
    const sessionReason = missingSessionAdapter(run.lastSession)
    return {
      ...run,
      phase,
      ...(latest.get(key(run)) !== run ? { replaced: true } : {}),
      ...(sessionReason ? { sessionReason } : {}),
    }
  })
}

/** Why the Success checks were not rehearsed, in words the person reads in status and next (#257). */
export const REHEARSAL_GAPS = {
  protected: 'the preview requires authentication',
  'no preview': 'no preview deployment was found',
  'no origin': 'no production site origin is set',
} as const

/** A person's decision recorded where the client's records could not be read (#275). */
const unheardNote = (run: StatusRun) =>
  run.unheard ? '; decided without a check that the person spoke' : ''

const unrehearsedNote = (run: StatusRun) =>
  run.unrehearsed ? `; Success not rehearsed: ${REHEARSAL_GAPS[run.unrehearsed]}` : ''

// The default needs no mention; a lighter level is worth seeing next to the work it applies to.
const approvalsNote = (run: StatusRun) =>
  run.approvals && run.approvals !== 'spec-and-result' ? ` (approvals: ${run.approvals})` : ''

// A plan that continues a released change says so while it is being planned and built (#97).
// So does one that adopts a lesson into the repository's guidance (#117).
const afterNote = (run: StatusRun, runs: readonly RunState[]) => {
  // A slice names its initiative and its place in it (#138).
  const slice = sliceOf(run as RunState, runs)
  return slice
    ? ` (slice ${slice.position} of ${slice.of} of ${slice.initiative})`
    : changeNote(run)
}

const changeNote = (run: StatusRun) =>
  run.after
    ? ` (${run.after.decision === 'iterate' ? 'iterates on' : 'removes'} ${run.after.slug})`
    : run.lesson
      ? ` (adopts lesson ${run.lesson.id})`
      : fromNote(run)

// A plan names the framed problem it started from, and the problem its plans (#244).
const fromNote = (run: StatusRun) => (run.from ? ` (from ${run.from.slug})` : '')

/** An initiative's progress: how many slices are merged, and the next one to plan or finish. */
function describeInitiative(run: StatusRun, runs: readonly RunState[]): string {
  if (run.phase === 'missing') return 'repository not found'
  if (!run.slices) return 'initiative in progress'
  const slices = sliceRuns(run as RunState, runs)
  const done = new Set(slices.filter((item) => item.run?.merge).map((item) => item.slice.slug))
  const dropped = slices.filter((item) => item.run?.phase === 'dropped').length
  const count = `${done.size} of ${slices.length} slices merged${dropped ? `, ${dropped} dropped` : ''}`
  const open = slices.filter((item) => !item.run?.merge && item.run?.phase !== 'dropped')
  if (!open.length) return `initiative, ${count}${fromNote(run)}`
  // Every slice in progress or ready to start, since independent ones run at once (#159).
  const all = run.slices ?? []
  const current = open.filter(
    (item) =>
      item.run ||
      needs(
        all,
        all.findIndex((slice) => slice.slug === item.slice.slug),
      ).every((name) => done.has(name)),
  )
  const shown = (current.length ? current : open.slice(0, 1)).map(
    (item) => `${item.slice.slug}${item.run ? ` (${item.run.phase})` : ''}`,
  )
  return `initiative, ${count}; next ${shown.join(', ')}${fromNote(run)}`
}

export function describe(
  run: StatusRun,
  runs: readonly RunState[] = [],
  invoke: SkillInvoker = defaultSkillInvoker,
  request = 'pull request',
): string {
  const rollout = rolloutLine(run)
  const checkpoint = checkpointStanding(run.checkpoints)
  const confirmations = personCheckLines(run.confirmations).join(' · ')
  if (run.kind === 'initiative' && run.phase !== 'dropped') {
    const initiative = describeInitiative(run, runs)
    return [initiative, rollout && `rollout ${rollout}`, checkpoint, confirmations]
      .filter(Boolean)
      .join('; ')
  }
  if (run.kind === 'problem') return describeProblem(run, runs)
  if (run.kind === 'question') return describeQuestion(run, runs)
  const change = describeChange(run, runs, invoke, request)
  const headless = run.headless
    ? run.headless.stop
      ? `headless stopped: ${run.headless.stop.message}`
      : run.headless.interrupted
        ? `headless ${interruptionLine(run.headless.interrupted, run.slug)}`
        : run.headless.lock
          ? `headless run with a lock that shows no owner: ${unownedLock(run.headless.lock).replace(/\.$/, '')}`
          : 'headless run in progress'
    : null
  const text = [change, headless, rollout && `rollout ${rollout}`, checkpoint, confirmations]
    .filter(Boolean)
    .join('; ')
  const slice = sliceOf(run as RunState, runs)
  // Planning and approved lines already name the slice through afterNote.
  return slice && run.phase !== 'planning' && run.phase !== 'approved'
    ? `${text} (slice ${slice.position} of ${slice.of} of ${slice.initiative})`
    : text
}

/** What a research spent against its budget, when the client's records could be read (#254). */
export function spentLine(spent: number | null, budget: number): string {
  return spent === null
    ? `budget ${count(budget)}, spend not readable`
    : `spent ${count(spent)} of ${count(budget)} output tokens`
}

/**
 * A researched question: being researched, or briefed, with what it spent (#254), and the frames
 * and plans started from it (#256).
 */
function describeQuestion(run: StatusRun, runs: readonly RunState[]): string {
  if (run.phase === 'missing') return 'repository not found'
  if (run.phase === 'dropped') return run.dropReason ?? 'question dropped'
  const research = run.research
  const spent = research ? `, ${spentLine(research.spent, research.budget)}` : ''
  if (run.phase !== 'briefed') return `question being researched${spent}`
  const started = runs.filter((other) => other.from?.run === run.id && !other.partOf)
  const framed = started.filter((other) => other.kind === 'problem').map((other) => other.slug)
  const planned = started.filter((other) => other.kind !== 'problem').map((other) => other.slug)
  return [
    `brief ready${spent}`,
    ...(framed.length ? [`framed as ${framed.join(', ')}`] : []),
    ...(planned.length ? [`planned as ${planned.join(', ')}`] : []),
  ].join('; ')
}

/** A framed problem: being framed, or the person's decision with its reason (#242). */
function describeProblem(run: StatusRun, runs: readonly RunState[]): string {
  if (run.phase === 'missing') return 'repository not found'
  if (run.phase === 'framing') return `problem being framed${fromNote(run)}`
  // Slices inherit the link; the problem names the plans started from it directly.
  const plans = runs.filter((other) => other.from?.run === run.id && !other.partOf)
  const note = `${run.frame?.note ?? 'problem'}${fromNote(run)}`
  return plans.length ? `${note}; planned as ${plans.map((plan) => plan.slug).join(', ')}` : note
}

function describeChange(
  run: StatusRun,
  runs: readonly RunState[],
  invoke: SkillInvoker,
  request: string,
): string {
  const failing = run.lastCheck?.checks.filter((check) => !check.passed).map((check) => check.name)
  const attempt = `attempt ${run.attempts} of ${run.limit ?? '?'}`
  switch (run.phase) {
    case 'planning':
      return `spec in progress${afterNote(run, runs)}`
    case 'approved':
      return `ready to build: ${invoke('wl-build', run.slug).command}${afterNote(run, runs)}`
    case 'building': {
      // A build in its own worktree says where its files are (#157).
      const where = run.worktree ? ` in ${run.worktree}` : ''
      if (!run.lastCheck) return `implementing${where}, no checks run yet${approvalsNote(run)}`
      return run.lastCheck.passed
        ? `${attempt}, checks passing${where}${approvalsNote(run)}`
        : `${attempt}, ${failing?.join(', ') || 'checks'} failing${where}${approvalsNote(run)}`
    }
    case 'blocked':
      return `attempt limit reached, ${failing?.join(', ') || 'checks'} failing`
    case 'committed':
      return run.pr
        ? `follow-up ${run.commit?.slice(0, 7)} ready for ${run.pr.url}: wl pr ${run.slug}${approvalsNote(run)}`
        : `commit ${run.commit?.slice(0, 7)}, ready for a ${request}: wl pr ${run.slug}${approvalsNote(run)}`
    case 'in review':
      return run.conflicting
        ? `${run.pr?.url ?? request} conflicts with its base: wl build start ${run.slug} --update`
        : `${run.pr?.url ?? `${request} open`}${approvalsNote(run)}${unrehearsedNote(run)}`
    case 'released':
      return `merged as ${run.merge?.commit.slice(0, 7)} on ${run.merge?.at.slice(0, 10)}`
    case 'closed':
      return `closed without merging: ${run.pr?.url ?? `its ${request}`}`
    case 'dropped':
      return run.dropReason ?? 'work dropped'
    case 'learned':
      return run.learned
        ? `${run.learned.decision}${run.learned.note ? `: ${run.learned.note}` : ''}`
        : 'slice complete for initiative rollout'
    case 'missing':
      return 'repository not found'
    case 'done':
      return 'done'
    // Only framed problems and researched questions reach these, and describe sends them away.
    case 'researching':
    case 'briefed':
      return describeQuestion(run, runs)
    case 'framing':
    case 'go':
    case 'on hold':
      return describeProblem(run, runs)
  }
}

export function formatRuns(
  runs: StatusRun[],
  grouped: boolean,
  invoke: SkillInvoker = defaultSkillInvoker,
  requestFor: (run: StatusRun) => string = () => 'pull request',
): string {
  const states = runs as RunState[]
  const width = Math.max(4, ...runs.map((run) => run.slug.length))
  const phaseWidth = Math.max(...runs.map((run) => run.phase.length))
  const line = (run: StatusRun) =>
    `${run.slug.padEnd(width)}  ${run.phase.padEnd(phaseWidth)}  ${describe(run, states, invoke, requestFor(run))}${unheardNote(run)}${run.sessionReason ? ` (${run.sessionReason})` : ''}`
  if (!grouped) return runs.map(line).join('\n')
  const home = homedir()
  const byRepo = new Map<string, StatusRun[]>()
  for (const run of runs) byRepo.set(run.repo, [...(byRepo.get(run.repo) ?? []), run])
  return [...byRepo]
    .map(([repo, list]) => {
      const shown = repo.startsWith(`${home}/`) ? `~${repo.slice(home.length)}` : repo
      return [shown, ...list.map((run) => `  ${line(run)}`)].join('\n')
    })
    .join('\n\n')
}

export const statusCommand: Command = {
  summary: 'Show where each piece of work is',
  usage: [USAGE],
  async run(args, io) {
    const { values } = parse(args, { all: { type: 'boolean' }, json: { type: 'boolean' } }, USAGE)
    const store = storeRoot(io.env)
    const root = mainRoot(io.cwd)
    const all = values.all === true || root === null
    const invalidEvents: InvalidEvent[] = []
    const recorded = listRuns(store, { repo: all ? undefined : (root ?? ''), invalidEvents })
    const conflicting = conflictingRuns(root ?? io.cwd, io.env, recorded)
    const runs = statusRuns(addCheckpointProgress(store, recorded), existsSync).map((run) =>
      withInterruption(
        store,
        conflicting.has(run.id) ? { ...run, conflicting: true as const } : run,
      ),
    )
    const roots = new Set(root ? [root] : [])
    for (const run of recorded) roots.add(run.repo)
    const leftovers = [...roots].flatMap((repo) =>
      leftoverWorktrees(repo, recorded, io.cwd).map((worktree) => ({ repo, worktree })),
    )
    const policy = root ? policySummary(store, root) : null
    const factory = root ? factoryStanding(store, root) : null
    const parked = root
      ? escalationsOf(store, openRuns(store, root), io.clock?.now() ?? Date.now()).filter(
          ({ ended }) => !ended,
        )
      : []
    if (values.json) {
      printJson(io, 'wholeloop/status@2', {
        ...(policy?.policy ? { policy } : {}),
        ...(factory ? { factory } : {}),
        ...(parked.length ? { parked } : {}),
        scope: all ? 'all' : 'repository',
        runs,
        ...(invalidEvents.length ? { invalidEvents } : {}),
        ...(leftovers.length
          ? { leftoverWorktrees: leftovers.map(({ worktree }) => worktree) }
          : {}),
      })
      return EXIT.ok
    }
    for (const invalid of invalidEvents) io.err(invalidEventLine(invalid))
    const invoke = skillInvoker(io.env, root)
    if (!runs.length) {
      const plan = invoke('wl-plan', '<idea>').command
      io.out(
        all
          ? `No work recorded yet. Start with ${plan}.`
          : `No work in this repository yet. Start with ${plan}.`,
      )
    }
    // Open work first: anything not yet in a pull request, most recent first.
    const order = (run: StatusRun) => (run.phase === 'in review' || run.phase === 'missing' ? 1 : 0)
    const shown = all ? runs : runs.filter((run) => !run.replaced)
    const replaced = runs.length - shown.length
    if (shown.length) {
      shown.sort((a, b) => order(a) - order(b) || b.updatedAt.localeCompare(a.updatedAt))
      if (!values.all && root === null) io.out('Not inside a git repository; showing all work.\n')
      const requests = new Map(
        [...new Set(shown.map(({ repo }) => repo))].map((repo) => [
          repo,
          hostFor(repo, io.env).change,
        ]),
      )
      io.out(formatRuns(shown, all, invoke, (run) => requests.get(run.repo) ?? 'pull request'))
    }
    for (const run of shown)
      for (const decision of run.policyDecisions ?? [])
        io.out(
          `${run.slug}: ${decisionLine(decision)}${decision.replaced ? ` Replaced by the person: ${decision.replaced}` : ''}`,
        )
    if (policy?.warning) io.out(policy.warning)
    if (factory) io.out(`Factory ${factory.phase}.${factory.message ? ` ${factory.message}` : ''}`)
    for (const line of [...watchLines(factory), ...parkedLines(parked)]) io.out(line)
    for (const { repo, worktree } of leftovers)
      io.out(statusLeftoverLine(worktree, repo === root ? undefined : repo))
    if (replaced)
      io.out(`${replaced} earlier runs replaced by later ones: wl status --all lists them.`)
    return EXIT.ok
  },
}
