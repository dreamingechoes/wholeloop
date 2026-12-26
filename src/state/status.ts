// wl status: where every piece of work is. Its JSON form is the stable interface for skills,
// scripts and a future desktop app, so fields are only ever added (#17). It reads what is recorded and
// asks nobody else: wl next asks the code host for conflicts, and wl pr --status for checks.

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import { boardNotes } from '../board/standing.js'
import { unsettledText } from '../build/exact.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { missingSessionAdapter } from '../cli/session.js'
import { defaultSkillInvoker, type SkillInvoker, skillInvoker } from '../cli/skill.js'
import { personCheckCount, personCheckLines } from '../confirm/evidence.js'
import { countsText } from '../discover/brief.js'
import { resultsOf } from '../discover/results.js'
import { mergeLines } from '../factory/choose.js'
import { duration, escalationsOf, openRuns, watchLines } from '../factory/escalation.js'
import { policyNotices } from '../factory/tell.js'
import { attemptsOf } from '../goal/attempts.js'
import { goalNote, unmeasuredText } from '../goal/lines.js'
import { patienceOf } from '../goal/settings.js'
import { type GoalSummary, standingText, summaryOf } from '../goal/standing.js'
import { hostFor } from '../hosts/index.js'
import { addCheckpointProgress, checkpointStanding } from '../learn/checkpoints.js'
import { decisionDue, successIn } from '../learn/decision-due.js'
import { maintenanceStanding } from '../maintenance/routines.js'
import {
  initiativeComplete,
  initiativeDone,
  ownerOf,
  problemDone,
  scopeRuns,
  sliceOf,
  sliceRuns,
  waitingFor,
} from '../plan/initiative.js'
import { agreedLines } from '../plan/proposal.js'
import { mergeWords } from '../policy/merge-words.js'
import { policySummary } from '../policy/policy.js'
import { pullWords } from '../pr/status.js'
import { scoresText } from '../review/gate.js'
import { rolloutLine } from '../rollout/state.js'
import { withInterruption } from '../run/interruption.js'
import { count } from '../shared/count.js'
import { mainRoot } from '../shared/git.js'
import { webUrl } from '../shared/web-url.js'
import { signalsStanding } from '../signals/sources.js'
import { type Attention, attentionNotes, attentionOf, GROUPS, type Group } from './attention.js'
import type { RunEvent } from './events.js'
import { factoryStanding } from './factory.js'
import type { GoalState } from './goals.js'
import { leftoverWorktrees, statusLeftoverLine } from './leftover-worktrees.js'
import { storeRoot } from './location.js'
import type { Phase, RunState } from './project.js'
import { reviewsAtWork } from './reviews.js'
import { listRuns, noRunNamed } from './runs.js'
import { serviceLines, serviceStanding } from './service.js'
import { type InvalidEvent, invalidEventLine } from './store.js'
import { viewHint } from './view-hint.js'

const USAGE = 'wl status [--all] [--json]'
const ONE_USAGE = 'wl status <slug> [--json]'

export type StatusPhase = Phase | 'missing' | 'done'
export type StatusRun = Omit<RunState, 'phase'> & {
  phase: StatusPhase
  replaced?: true
  /** Released work that waits only for the person's decision on its outcome (#462, #600). */
  decisionDue?: true
  sessionReason?: string
}

/** Ended by the person, unless something started from it since. */
function endedHere(run: RunState, runs: readonly RunState[]): boolean {
  const { ended } = runs.find(({ id }) => id === run.scopeOf?.run) ?? run
  return (
    ended !== undefined &&
    !runs.some((other) => (other.from?.run ?? other.partOf?.run) === run.id && !other.scopeOf)
  )
}

const endedText = ({ kind, ended }: StatusRun) =>
  `ended with its ${kind === 'problem' ? 'decision to go ahead' : kind === 'initiative' ? 'approved PRD' : 'approved spec'}${ended?.note ? `: ${ended.note}` : ''}`

export function statusRuns(
  runs: RunState[],
  exists: (path: string) => boolean,
  hasSuccess: (run: RunState) => boolean = () => false,
): StatusRun[] {
  // Match slug lookup within each repository. Across repositories the same slug is separate work.
  const key = (run: RunState) => `${run.repo}\0${run.slug}`
  const latest = new Map<string, RunState>()
  for (const run of runs) {
    const current = latest.get(key(run))
    if (!current || current.updatedAt < run.updatedAt) latest.set(key(run), run)
  }
  return runs.map((run) => {
    // The same slug can be in another repository, and only the latest run of one can be decided.
    const due =
      latest.get(key(run)) === run &&
      !run.ended &&
      decisionDue(
        run,
        runs.filter(({ repo }) => repo === run.repo),
        hasSuccess,
      )
    const phase: StatusPhase = !exists(run.repo)
      ? 'missing'
      : due
        ? 'released'
        : endedHere(run, runs) ||
            (!run.scopeOf && initiativeDone(run, runs)) ||
            problemDone(run, runs)
          ? 'done'
          : // Its slices are out, and what is left is to release, measure and decide.
            (run.scopeOf || run.scopes) && run.phase === 'approved' && initiativeComplete(run, runs)
            ? 'released'
            : run.phase
    const sessionReason = missingSessionAdapter(run.lastSession)
    return {
      ...run,
      phase,
      ...(latest.get(key(run)) !== run ? { replaced: true } : {}),
      ...(due && phase !== 'missing' ? { decisionDue: true } : {}),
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
  run.repairs
    ? ` (repairs ${run.repairs.slug}, error ${run.repairs.error.id})`
    : run.after
      ? ` (${run.after.decision === 'iterate' ? 'iterates on' : 'removes'} ${run.after.slug})`
      : run.lesson
        ? ` (adopts lesson ${run.lesson.id})`
        : fromNote(run)

/** The fixes that started from an error of this change, so both sides name each other (#503). */
const repairedBy = (run: StatusRun, runs: readonly RunState[]) =>
  runs
    .filter(
      ({ repairs, phase }) => repairs?.run === run.id && !['dropped', 'closed'].includes(phase),
    )
    .map(
      ({ slug, repairs, merge }) =>
        `error ${repairs?.error.id} ${merge ? 'repaired by' : 'has a fix in progress,'} ${slug}`,
    )
    .join(', ')

// A plan names the framed problem it started from, and the problem its plans (#244).
const fromNote = (run: StatusRun) => (run.from ? ` (from ${run.from.slug})` : '')

/** An initiative's progress: how many slices are merged, and the next one to plan or finish. */
function describeInitiative(run: StatusRun, runs: readonly RunState[]): string {
  if (run.phase === 'missing') return 'repository not found'
  if (!run.slices) return 'initiative in progress'
  const kind = run.scopeOf ? '' : 'initiative, '
  const slices = sliceRuns(run as RunState, runs)
  const done = slices.filter((item) => item.run?.merge)
  const dropped = slices.filter((item) => item.run?.phase === 'dropped').length
  const count = `${done.length} of ${slices.length} slices merged${dropped ? `, ${dropped} dropped` : ''}`
  const open = slices.filter((item) => !item.run?.merge && item.run?.phase !== 'dropped')
  if (!open.length) return `${kind}${count}${fromNote(run)}`
  // Every slice in progress or ready to start, since independent ones run at once (#159).
  // What a scope waits for can be in another one, so its initiative says what is ready.
  const whole = (runs.find(({ id }) => id === run.scopeOf?.run) ?? run) as RunState
  const listed = sliceRuns(whole, runs)
  const current = open.filter(
    (item) =>
      item.run ||
      !waitingFor(
        whole,
        listed,
        listed.findIndex(({ slice }) => slice.slug === item.slice.slug),
      ).length,
  )
  const after = whole.scopes?.find(({ slug }) => slug === run.slug)?.after
  if (!current.length && after) return `${count}; starts after ${after.join(', ')}`
  const shown = (current.length ? current : open.slice(0, 1)).map(
    (item) => `${item.slice.slug}${item.run ? ` (${item.run.phase})` : ''}`,
  )
  return `${kind}${count}; next ${shown.join(', ')}${fromNote(run)}`
}

export function describe(
  run: StatusRun,
  runs: readonly RunState[] = [],
  invoke: SkillInvoker = defaultSkillInvoker,
  request = 'pull request',
): string {
  if (run.phase === 'done' && run.ended) return endedText(run)
  const rollout = rolloutLine(run)
  const checkpoint = checkpointStanding(run.checkpoints)
  const confirmations = personCheckCount(run.confirmations)
  const decision =
    run.decisionDue && `waits for your decision: ${invoke('wl-learn', run.slug).command}`
  if (run.kind === 'initiative' && run.phase !== 'dropped') {
    const initiative = describeInitiative(run, runs)
    return [
      initiative,
      rollout && `rollout ${rollout}`,
      checkpoint,
      confirmations,
      repairedBy(run, runs),
      decision,
    ]
      .filter(Boolean)
      .join('; ')
  }
  if (run.kind === 'problem') return describeProblem(run, runs)
  if (run.kind === 'question') return describeQuestion(run, runs)
  const change = describeChange(run, runs, invoke, request)
  const text = [
    change,
    rollout && `rollout ${rollout}`,
    checkpoint,
    confirmations,
    repairedBy(run, runs),
    decision,
  ]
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
  const found = research?.found ? countsText(research.found) : 'brief ready'
  const check = research?.check && resultsOf(research.check).findings
  const unsupported = check?.filter(({ result }) => result === 'unsupported').length
  return [
    `${found}${spent}`,
    ...(check ? [`${unsupported || 'none'} of ${check.length} findings unsupported`] : []),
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
  if (run.lastCheck?.goal && run.lastCheck.goal.result !== 'gain' && !failing?.length)
    failing?.push(`the gain for ${run.lastCheck.goal.goal.slug}`)
  if (run.lastCheck?.reserved?.failed.length) failing?.push('a reserved check')
  if (run.lastCheck?.ignored?.needed) failing?.push('a file that Git ignores')
  const attempt = `attempt ${run.attempts} of ${run.limit ?? '?'}`
  switch (run.phase) {
    case 'planning':
      return `spec in progress${afterNote(run, runs)}`
    case 'approved':
      return `ready to build: ${invoke('wl-build', run.slug).command}${afterNote(run, runs)}`
    case 'building': {
      // A build in its own worktree says where its files are (#157).
      const where = run.worktree ? ` in ${run.worktree}` : ''
      if (run.unable)
        return `${run.unable.map(({ name, reason }) => `${name} could not run: ${reason}`).join(', ')}${where}${approvalsNote(run)}`
      if (run.unsettled) return `${unsettledText(run.unsettled)}${where}${approvalsNote(run)}`
      if (run.unmeasured) return `${unmeasuredText(run.unmeasured)}${where}${approvalsNote(run)}`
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
        : `commit ${run.commit?.slice(0, 7)}, ${run.outside ? 'not built with wl, ' : ''}ready for a ${request}: wl pr ${run.slug}${approvalsNote(run)}`
    case 'in review':
      if (run.policyMerge?.commit)
        return `${run.pr?.url}, ${mergeWords(run.policyMerge)}: wl release ${run.slug} records it`
      return `${run.pr?.url ?? `${request} open`}${pullNote(run)}${approvalsNote(run)}${unrehearsedNote(run)}${run.outside ? ', not built with wl' : ''}`
    case 'released':
      return `${run.merge ? `merged as ${run.merge.commit.slice(0, 7)} on ${run.merge.at.slice(0, 10)}` : `since ${run.outside?.since}, declared by the person`}${run.outside ? ', not built with wl' : ''}`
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

const pullNote = (run: StatusRun) => {
  const words = pullWords(run)
  return words ? `; last read: ${words}` : ''
}

/** The points a policy decided, which wl log tells with their evidence. */
function policyNote(run: StatusRun): string[] {
  const decisions = run.policyDecisions ?? []
  return [
    ...decisions.map(
      ({ id, point, angles, replaced }) =>
        `${point} decided by policy${angles ? ` ${id}, ${scoresText(angles)}` : ''}${replaced ? ' and replaced by the person' : ''}`,
    ),
    // A rollout has one for each step, and its line already says where it is.
    ...new Set(
      (run.laterDecisions ?? []).map(
        ({ id, point, replaced }) =>
          `${point} decided by policy ${id}${point === 'merge' ? ', and no person read it' : ''}${replaced ? ', and replaced by the person' : ''}`,
      ),
    ),
  ]
}

/** What a headless run went on after, until its work is merged. */
function readsNote({ phase, headless }: StatusRun): string[] {
  if (!['approved', 'building', 'committed', 'in review'].includes(phase)) return []
  const first = headless?.turns.find(({ reads }) => reads)?.reads?.first
  return first ? [`went on after the client refused ${first}`] : []
}

/** A question with its brief was answered, whatever the person does next (#590). */
const phaseName = ({ phase }: StatusRun) => (phase === 'briefed' ? 'answered' : phase)

const later = (run: StatusRun) => (run.phase === 'in review' || run.phase === 'missing' ? 1 : 0)
/** Open work first: anything not yet in a pull request, most recent first. */
export const inOrder = (a: StatusRun, b: StatusRun): number =>
  later(a) - later(b) || b.updatedAt.localeCompare(a.updatedAt)

/** One line for each run, under what it needs from the person. */
export function formatRuns(
  runs: StatusRun[],
  grouped: boolean,
  invoke: SkillInvoker = defaultSkillInvoker,
  requestFor: (run: StatusRun) => string = () => 'pull request',
  {
    events,
    now,
    among = runs,
  }: {
    events: Map<string, RunEvent[]>
    now: number
    /** Everything that can say where a run stands, when only part of it is shown. */
    among?: StatusRun[]
  } = {
    events: new Map(),
    now: Date.now(),
  },
): string {
  const states = among as RunState[]
  const width = Math.max(4, ...runs.map((run) => run.slug.length + (run.scopeOf ? 2 : 0)))
  const phaseWidth = Math.max(...runs.map((run) => phaseName(run).length))
  // Each scope goes right under its initiative, whatever group that is in.
  const nested = new Map(
    runs.map((run) => [
      run.id,
      scopeRuns(run as RunState, states).flatMap(
        ({ run: scope }) => runs.find(({ id }) => id === scope?.id) ?? [],
      ),
    ]),
  )
  const inside = new Set([...nested.values()].flat())
  const line = (run: StatusRun, attention: Attention, name = run.slug) => {
    const where = attention.text ?? describe(run, states, invoke, requestFor(run))
    const merged =
      run.phase === 'in review' && attention.group === 'review'
        ? `, then wl release ${run.slug} once it is merged`
        : ''
    const notes = [
      ...(run.maintenance ? [`maintenance ${run.maintenance.routine}`] : []),
      ...(run.goalOf ? [goalNote(run)] : []),
      ...(run.signal ? [`signal ${run.signal.item} of ${run.signal.source}`] : []),
      ...attentionNotes(attention, now),
      ...policyNote(run),
      ...readsNote(run),
    ].join(', ')
    return `${name.padEnd(width)}  ${phaseName(run).padEnd(phaseWidth)}  ${where}${merged}${unheardNote(run)}${run.sessionReason ? ` (${run.sessionReason})` : ''} (${notes})`
  }
  const standing = (run: StatusRun) => attentionOf(run, events.get(run.id) ?? [])
  const block = (list: StatusRun[], indent: string) => {
    const placed = list
      .filter((run) => !inside.has(run))
      .map((run) => ({ run, attention: standing(run) }))
    const groups = (Object.keys(GROUPS) as Group[])
      .map((group) => ({ group, items: placed.filter((item) => item.attention.group === group) }))
      .filter(({ items }) => items.length)
    // A heading over all there is would say nothing.
    const plain = groups.length === 1 && groups[0]?.group === 'other'
    return groups
      .map(({ group, items }) =>
        [
          ...(plain ? [] : [`${indent}${GROUPS[group]}`]),
          ...items.flatMap(({ run, attention }) =>
            [
              line(run, attention),
              ...(nested.get(run.id) ?? []).map((scope) =>
                line(scope, standing(scope), `  ${scope.slug}`),
              ),
            ].map((text) => `${indent}${plain ? '' : '  '}${text}`),
          ),
        ].join('\n'),
      )
      .join('\n\n')
  }
  if (!grouped) return block(runs, '')
  const home = homedir()
  const byRepo = new Map<string, StatusRun[]>()
  for (const run of runs) byRepo.set(run.repo, [...(byRepo.get(run.repo) ?? []), run])
  return [...byRepo]
    .map(([repo, list]) => {
      const shown = repo.startsWith(`${home}/`) ? `~${repo.slice(home.length)}` : repo
      return `${shown}\n${block(list, '  ')}`
    })
    .join('\n\n')
}

/** Where the team follows a published plan. */
function publicationLines(publication: RunState['publication']): string[] {
  if (!publication) return []
  const { destination, milestone, issues } = publication
  return [
    `Published ${webUrl(destination) ? 'at' : 'through'} ${destination}`,
    ...(milestone ? [milestone, ...issues] : issues).map(
      ({ slice, evidence, url, file, title }) =>
        `- ${slice ?? 'milestone'}: ${url ?? file ?? title}${evidence === 'prepared' ? ' (prepared, not created)' : ''}`,
    ),
  ]
}

/** Where the team follows each launch: of the work, of its scopes, or of what a slice is part of. */
function boardAddresses(named: StatusRun[], shown: StatusRun[], all: StatusRun[]): string[] {
  const owners = named.flatMap((run) => ownerOf(run as RunState, all as RunState[]) ?? [])
  const scopes = shown.filter(({ scopeOf }) => named.some(({ id }) => id === scopeOf?.run))
  const found = new Map([...named, ...owners, ...scopes].map(({ slug, board }) => [slug, board]))
  return [...found].flatMap(([slug, board]) =>
    boardNotes(board).map((line) => `Board of ${slug}: ${line}`),
  )
}

const goalLines = (goals: (GoalSummary & { repo: string })[], all: boolean): string[] =>
  goals.map(
    (goal) =>
      `Goal ${goal.slug}${all ? ` in ${basename(goal.repo)}` : ''}: ${standingText(goal)}${goal.state === 'proposed' ? ' It waits for your agreement.' : ''}`,
  )

export const statusCommand: Command = {
  summary: 'Show where each piece of work is',
  usage: [USAGE, ONE_USAGE],
  async run(args, io) {
    const {
      values,
      positionals: [slug, ...extra],
    } = parse(args, { all: { type: 'boolean' }, json: { type: 'boolean' } }, USAGE, true)
    if (extra.length || (slug && values.all))
      throw usageError('Name one piece of work, or use --all without a name.', ONE_USAGE)
    const now = io.clock?.now() ?? Date.now()
    const store = storeRoot(io.env)
    const root = mainRoot(io.cwd)
    const all = values.all === true || root === null
    const invalidEvents: InvalidEvent[] = []
    const events = new Map<string, RunEvent[]>()
    const recordedGoals: GoalState[] = []
    const recorded = listRuns(store, {
      repo: all ? undefined : (root ?? ''),
      invalidEvents,
      events,
      goals: recordedGoals,
    })
    const everything = statusRuns(
      addCheckpointProgress(store, recorded),
      existsSync,
      successIn(store),
    ).map((run) => withInterruption(store, run))
    const named = everything.filter((run) => run.slug === slug && !run.replaced)
    // One that is over is in wl goal, as learned work is in wl log.
    const goals = recordedGoals
      .map((goal) => ({
        ...summaryOf(goal, attemptsOf(goal, recorded), now, patienceOf(goal.repo)),
        repo: goal.repo,
      }))
      .filter((goal) => (slug ? goal.slug === slug : goal.state !== 'ended'))
    if (slug && !named.length && !goals.length)
      throw noRunNamed(slug, {
        what: 'work *',
        next: 'check the name with wl status.',
        among: [...everything, ...recordedGoals],
      })
    // An initiative is told with its scopes and its slices.
    const runs = slug
      ? everything.filter(
          (run) =>
            named.includes(run) ||
            (!run.replaced &&
              named.some(({ id }) => id === run.partOf?.run || id === run.scopeOf?.run)),
        )
      : everything
    const roots = new Set(root ? [root] : [])
    for (const run of recorded) roots.add(run.repo)
    const leftovers = [...roots].flatMap((repo) =>
      leftoverWorktrees(repo, recorded, io.cwd, reviewsAtWork(store, repo)).map((worktree) => ({
        repo,
        worktree,
      })),
    )
    const policy = root ? policySummary(store, root) : null
    const factory = root ? factoryStanding(store, root) : null
    const service = root ? serviceStanding(store, root) : null
    const maintenance = root && !slug ? maintenanceStanding({ root, store }) : undefined
    const signals = root && !slug ? signalsStanding({ root, store }, io.env, now) : undefined
    const parked = root
      ? escalationsOf(store, openRuns(store, root), now).filter(({ ended }) => !ended)
      : []
    if (values.json) {
      printJson(io, 'wholeloop/status@2', {
        ...(policy?.policy ? { policy } : {}),
        ...(factory ? { factory } : {}),
        ...(service ? { factoryService: service } : {}),
        ...(maintenance ? { maintenance } : {}),
        ...(signals ? { signals } : {}),
        ...(parked.length ? { parked } : {}),
        ...(goals.length ? { goals: goals.map(({ repo: _repo, ...goal }) => goal) } : {}),
        scope: all ? 'all' : 'repository',
        runs: runs.map((run) => {
          const { group, since, spent } = attentionOf(run, events.get(run.id) ?? [])
          return { ...run, group, since, ...(spent ? { spent } : {}) }
        }),
        ...(invalidEvents.length ? { invalidEvents } : {}),
        ...(leftovers.length
          ? { leftoverWorktrees: leftovers.map(({ worktree }) => worktree) }
          : {}),
      })
      return EXIT.ok
    }
    for (const invalid of invalidEvents) io.err(invalidEventLine(invalid))
    const invoke = skillInvoker(io.env, root)
    if (!runs.length && !goals.length) {
      const plan = invoke('wl-plan', '<idea>').command
      io.out(
        all
          ? `No work recorded yet. Start with ${plan}.`
          : `No work in this repository yet. Start with ${plan}.`,
      )
    }
    const shown = all ? runs : runs.filter((run) => !run.replaced)
    const replaced = runs.length - shown.length
    if (shown.length) {
      shown.sort(inOrder)
      if (!values.all && root === null) io.out('Not inside a git repository; showing all work.\n')
      const requests = new Map(
        [...new Set(shown.map(({ repo }) => repo))].map((repo) => [
          repo,
          hostFor(repo, io.env).change,
        ]),
      )
      io.out(
        formatRuns(shown, all, invoke, (run) => requests.get(run.repo) ?? 'pull request', {
          events,
          now,
          among: everything,
        }),
      )
    }
    for (const line of goalLines(goals, all)) io.out(line)
    for (const { chosen, tracker } of named)
      if (chosen && tracker) io.out(`Item ${tracker.id} went before the rest for this: ${chosen}.`)
    for (const { criteria } of named)
      if (criteria) for (const line of agreedLines(criteria)) io.out(line)
    // The list has one short line for each piece of work, so what the person saw is told here (#593).
    if (slug)
      for (const { confirmations } of named)
        for (const line of personCheckLines(confirmations)) io.out(line)
    for (const { publication } of named)
      for (const line of publicationLines(publication)) io.out(line)
    for (const line of boardAddresses(named, runs, everything)) io.out(line)
    // The rest is about the repository and not about one piece of work.
    if (slug) return EXIT.ok
    // Who never let the factory work has no use for a policy that ended long ago.
    const [ends] = root && factory ? policyNotices({ root, store }, now) : []
    if (ends) io.out(`${ends.text} Next: ${ends.next}`)
    else if (policy?.warning) io.out(policy.warning)
    if (factory) io.out(`Factory ${factory.phase}.${factory.message ? ` ${factory.message}` : ''}`)
    for (const line of watchLines(factory, false)) io.out(line)
    for (const line of serviceLines(service, factory?.phase === 'stopping')) io.out(line)
    const { left = [], merges = [] } = factory?.watch ?? factory ?? {}
    for (const line of mergeLines(merges)) io.out(line)
    if (left.length)
      io.out(
        `${left.length} queued ${left.length === 1 ? 'item stays' : 'items stay'} for now. See why with wl factory next.`,
      )
    if (maintenance)
      io.out(
        maintenance.readAt
          ? `Maintenance: ${maintenance.open} open ${maintenance.open === 1 ? 'proposal' : 'proposals'}, read ${duration(Math.max(0, Math.round((now - Date.parse(maintenance.readAt)) / 1000)))} ago. See wl maintain.`
          : 'Maintenance: a routine was never read. Read it with wl maintain.',
      )
    if (signals)
      io.out(
        signals.readAt
          ? `Signals: ${signals.open} ${signals.open === 1 ? 'deserves' : 'deserve'} a task and ${signals.open === 1 ? 'has' : 'have'} none, read ${duration(Math.max(0, Math.round((now - Date.parse(signals.readAt)) / 1000)))} ago. See wl signals.`
          : 'Signals: a source was never read. Read it with wl signals.',
      )
    for (const { repo, worktree } of leftovers)
      io.out(statusLeftoverLine(worktree, repo === root ? undefined : repo))
    if (replaced)
      io.out(`${replaced} earlier runs replaced by later ones: wl status --all lists them.`)
    const hint = values.all ? viewHint(store, io.env, invoke) : null
    if (hint) io.out(hint)
    return EXIT.ok
  },
}
