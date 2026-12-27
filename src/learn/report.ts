// What wl learn answers once the change was read, with the decision when there was one.

import { caseFirst } from '../against/next.js'
import { boardLines, type boardStandingOf } from '../board/standing.js'
import type { loadRun } from '../build/context.js'
import { formatCriteria } from '../build/criteria.js'
import { chainOn } from '../check/chosen.js'
import { personCheckLines } from '../confirm/evidence.js'
import { hostFor } from '../hosts/index.js'
import { metricLines, metricOutput } from '../metrics/read.js'
import { type requireReply, UNHEARD_LINE } from '../person/heard.js'
import { initiativeComplete, ownerOf, sliceLine, sliceOf, sliceRuns } from '../plan/initiative.js'
import type { ErrorView } from '../product-errors/read.js'
import { errorLines } from '../product-errors/text.js'
import { type awaitDeployment, deploymentLine } from '../release/deployment.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import type { RunState } from '../state/run-state.js'
import { followNext } from '../status/next.js'
import type { planAfter, prepareFlagRemoval } from './follow-up.js'
import { notCompared, notComparedLines } from './impact.js'
import { leftTaskLine } from './next-task.js'
import { FINAL, type LearnOptions } from './options.js'
import { type pendingSuccessChecks, successCheckLines } from './person-checks.js'
import type { Evidence } from './read-evidence.js'
import { openScopesLine } from './scope-standing.js'

export interface Learned {
  io: Io
  context: ReturnType<typeof loadRun>
  runs: RunState[]
  values: LearnOptions
  decision?: string
  evidence: Evidence
  heard?: ReturnType<typeof requireReply>['heard']
  replaces: { decision: string; note: string | null } | null
  pendingChecks: ReturnType<typeof pendingSuccessChecks>
  deployment: Awaited<ReturnType<typeof awaitDeployment>> | null
  errors: ErrorView | null
  followUp?: Awaited<ReturnType<typeof prepareFlagRemoval>>
  follow?: ReturnType<typeof planAfter>
  board: ReturnType<typeof boardStandingOf>
}

/** The answer for a script. */
export function learnedJson(learned: Learned) {
  const { io, context, values, decision, evidence, heard, replaces, pendingChecks } = learned
  const { errors, followUp, follow, board } = learned
  const { root, run } = context
  const { metrics, success, impact } = evidence
  printJson(io, 'wholeloop/learn@1', {
    host: hostFor(root, io.env, run.pr?.url).id,
    run: run.id,
    slug: run.slug,
    success,
    decision: decision ?? null,
    note: values.note ?? null,
    ...metricOutput(metrics),
    ...(heard ? { heard } : {}),
    ...(replaces ? { replaces } : {}),
    ...(decision && notCompared(impact).length ? { notCompared: notCompared(impact) } : {}),
    ...(followUp ? { followUp } : {}),
    ...(follow ? { follow } : {}),
    ...(run.confirmations ? { confirmations: run.confirmations } : {}),
    ...(pendingChecks.length ? { pendingChecks } : {}),
    ...(run.merge?.confirmed === undefined ? {} : { confirmed: run.merge.confirmed }),
    ...(board ? { board } : {}),
    ...(errors ? { errors: errors.report } : {}),
  })
}

/** Which slices are merged, and what the reviewer and the person confirmed. */
function standingLines({ context: { run }, runs, deployment }: Learned) {
  const slice = sliceOf(run, runs)
  const initiative = runs.find((candidate) => candidate.id === run.partOf?.run)
  const owner = ownerOf(run, runs)
  const merged = initiative
    ? sliceRuns(initiative, runs).filter((item) => item.run?.merge).length
    : 0
  return [
    ...(slice ? [sliceLine(slice), `${merged} of ${slice.of} slices merged.`] : []),
    ...(owner && initiativeComplete(owner, runs)
      ? [`${owner.scopeOf ? 'Scope' : 'Initiative'} ${owner.slug} is complete.`]
      : []),
    ...(run.merge?.confirmed?.length
      ? [
          'Confirmed by the reviewer before the merge:',
          ...run.merge.confirmed.map((text) => `- ${text}`),
        ]
      : []),
    ...(deployment?.state === 'failed' || deployment?.state === 'unknown'
      ? [deploymentLine(deployment)]
      : []),
    ...personCheckLines(run.confirmations),
  ]
}

function followUpLines(followUp: NonNullable<Learned['followUp']>) {
  return [
    `Flag removal proposal: ${followUp.file} (${followUp.evidence}).`,
    ...(followUp.detail ? [followUp.detail] : []),
  ]
}

function decidedLines(
  { context, values, evidence, heard, replaces, followUp, follow }: Learned,
  decision: string,
) {
  const { root, store, run } = context
  // The note is the person's own words, so it is quoted as given rather than spliced into a sentence.
  return [
    `Recorded: ${decision}.${values.note ? ` Reason: ${values.note}` : ''}`,
    ...(replaces
      ? [`Replaces ${replaces.decision}${replaces.note ? `: ${replaces.note}` : '.'}`]
      : []),
    ...leftTaskLine(run, decision),
    ...notComparedLines(evidence.impact),
    ...(heard === 'unknown' ? [UNHEARD_LINE] : []),
    ...(followUp ? followUpLines(followUp) : []),
    ...openScopesLine(store, root, run),
    // A slice's decision leads to the next slice of its initiative (#140).
    ...(follow
      ? [`Next: plan it now with ${follow.command}, in this turn, up to its approval.`]
      : run.partOf
        ? [followNext(chainOn(root))]
        : []),
  ]
}

/** The answer for a person, with what they can decide next. */
export function learnedText(learned: Learned) {
  const { io, context, decision, evidence, pendingChecks, errors, followUp, board } = learned
  const { root, store, run } = context
  const { metrics, success } = evidence
  const lines = [
    ...standingLines(learned),
    ...metricLines(metrics),
    ...boardLines(board),
    ...(!decision || errors?.unseen.length ? errorLines(errors?.report, run.slug) : []),
    ...(!decision && followUp ? followUpLines(followUp) : []),
    ...(success.length
      ? formatCriteria(success).map((line) => line.replace(/^Criteria:$/, 'Success:'))
      : [
          `The ${run.outside ? 'outcome' : 'spec'} says nothing about how to tell whether the change succeeded.`,
        ]),
    ...successCheckLines(pendingChecks),
    ...(decision
      ? decidedLines(learned, decision)
      : [
          `Next: ${caseFirst(root, store, run, FINAL)}ask the person whether to keep the change, iterate on it or remove it, then run wl learn ${run.slug} --decision <keep|iterate|remove> --note "<why>"`,
        ]),
  ]
  io.out(lines.join('\n'))
}
