// Where every piece of work is, for wl status, the page and whatever cleans up. It reads what is recorded
// and asks nobody else, so it answers without the network (#17).

import { homedir } from 'node:os'
import { missingSessionAdapter } from '../agent/session.js'
import { defaultSkillInvoker, type SkillInvoker } from '../agent/skill.js'
import { unsettledText } from '../build/exact.js'
import { personCheckCount } from '../confirm/evidence.js'
import { countsText } from '../discover/brief.js'
import { resultsOf } from '../discover/results.js'
import { goalNote, unmeasuredText } from '../goal/lines.js'
import { checkpointStanding } from '../learn/checkpoints.js'
import { decisionDue } from '../learn/decision-due.js'
import {
  initiativeComplete,
  initiativeDone,
  problemDone,
  scopeRuns,
  sliceOf,
  sliceRuns,
  waitingFor,
} from '../plan/initiative.js'
import { mergeWords } from '../policy/merge-words.js'
import { pullWords } from '../pr/status.js'
import { scoresText } from '../review/gate.js'
import { rolloutLine } from '../rollout/state.js'
import { count } from '../shared/count.js'
import type { RunLogs } from '../state/kept-runs.js'
import type { Phase, RunState } from '../state/run-state.js'
import { type Attention, attentionNotes, attentionOf, GROUPS, type Group } from './attention.js'

type StatusPhase = Phase | 'missing' | 'done'

export type StatusRun = Omit<RunState, 'phase'> & {
  phase: StatusPhase
  replaced?: true
  /** Released work that waits only for the person's decision on its outcome (#462, #600). */
  decisionDue?: true
  sessionReason?: string
}

/** Ended by the person, unless something started from it since. */
function endedHere(run: RunState, runs: readonly RunState[]): boolean {
  const { ended } = (run.scopeOf && runs.find(({ id }) => id === run.scopeOf?.run)) || run
  return (
    ended !== undefined &&
    !runs.some((other) => (other.from?.run ?? other.partOf?.run) === run.id && !other.scopeOf)
  )
}

const endedText = ({ kind, ended }: StatusRun) =>
  `ended with its ${kind === 'problem' ? 'decision to go ahead' : kind === 'initiative' ? 'approved PRD' : 'approved spec'}${ended?.note ? `: ${ended.note}` : ''}`

/** Each run with what can only be known by looking at the others or at the disk. */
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
  // Asked once for each repository, because the work that ended long ago is most of it.
  const here = new Map<string, RunState[]>()
  for (const run of runs) {
    const list = here.get(run.repo)
    if (list) list.push(run)
    else here.set(run.repo, [run])
  }
  const found = new Map([...here.keys()].map((repo) => [repo, exists(repo)]))
  return runs.map((run) => {
    // The same slug can be in another repository, and only the latest run of one can be decided.
    const due =
      latest.get(key(run)) === run &&
      !run.ended &&
      decisionDue(run, here.get(run.repo) ?? [], hasSuccess)
    const phase: StatusPhase = !found.get(run.repo)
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
      ({ repairs, phase }) =>
        repairs && repairs.run === run.id && !['dropped', 'closed'].includes(phase),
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

/** Where a run is, in one line. */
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
    events: Pick<RunLogs, 'get'>
    now: number
    /** Everything that can say where a run stands, when only part of it is shown. */
    among?: StatusRun[]
  } = {
    events: { get: () => [] },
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
  const standing = (run: StatusRun) => attentionOf(run, () => events.get(run.id))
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
