// outcome.md takes the place of a spec for a change that wl did not build (#591). It has the forms of
// one, so every reading works on it, and it holds no criterion or check of a build that nobody saw.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RunContext } from '../build/context.js'
import { type MetricScope, plannedMetrics } from '../metrics/plan.js'
import { requireReply } from '../person/heard.js'
import type { Asked } from '../person/place.js'
import { bodyHash, measuredProblems, parseSpec, SUCCESS } from '../plan/spec.js'
import { releasePlan } from '../release/launch.js'
import { startingRollout } from '../rollout/state.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { RunState } from '../state/run-state.js'
import { findRun } from '../state/runs.js'
import { appendEvent, readRun, writeRunFile } from '../state/store.js'
import { workFolder } from '../workspace/paths.js'

const OUTCOME_FILE = 'outcome.md'
const NOT_BUILT = 'Not built with wl: no criteria, checks or approval were recorded.'
/** The checks of a branch did run, so only the rest is missing (#592). */
export const NO_CRITERIA = 'Not built with wl: no acceptance criteria or approval were recorded.'

/** What `wl` does not know about such a change, said wherever it is shown. */
export const notBuilt = ({ outside }: Pick<RunState, 'outside'>) =>
  outside?.branch ? NO_CRITERIA : NOT_BUILT

/** Where the document of work that wl did not build is. */
export const outcomePath = (root: string, slug: string) =>
  join(workFolder(root, slug), OUTCOME_FILE)

const ROLLOUT_DRAFT = `## Rollout
Flag: flag.<name>

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| <percent>% | <when it can start> | <when it can go on> | <when to go back> |
`

/** Writes what is missing of the document, and keeps every word that is there. */
export function draftOutcome(
  path: string,
  run: { slug: string; purpose: string; rollout: boolean },
) {
  const text = existsSync(path)
    ? readFileSync(path, 'utf8')
    : `---
slug: ${run.slug}
---
# ${run.purpose}

## Goal
${run.purpose}

## ${SUCCESS}
- [ ] <What shows that it worked> — checked by metric "<name>" <target>, command "<command>" or the person
`
  const needsRollout = run.rollout && !parseSpec(text).sections.has('Rollout')
  const next = needsRollout ? `${text.trimEnd()}\n\n${ROLLOUT_DRAFT}` : text
  if (!existsSync(path) || next !== text) writeFileSync(path, next)
}

function outcomeProblems(scope: MetricScope, text: string): string[] {
  const spec = parseSpec(text)
  const problems = measuredProblems(spec)
  if (!spec.sections.get(SUCCESS)?.trim())
    problems.push(`${SUCCESS} is empty. Write at least one check, because the decision needs it.`)
  if (scope.run.outside?.rollout && !spec.sections.get('Rollout')?.trim())
    problems.push('Rollout is empty. Write its flag and its steps.')
  if (!problems.length) problems.push(...plannedMetrics(scope, spec).problems)
  return problems
}

/**
 * Takes what the person agreed to measure. Its commands run on this machine later with nobody
 * present, so a change of the document needs their word again, as a spec needs an approval.
 */
export function readOutcome(context: RunContext, io: Asked): RunState {
  const { root, store, run } = context
  if (!run.outside) return run
  if (!run.merge && !run.outside.since)
    throw new CliError(
      `${run.slug} is not merged yet, so there is nothing to measure.`,
      EXIT.refused,
      run.pr ? `wl release ${run.slug}, once it is merged.` : `wl pr ${run.slug}`,
    )
  const path = outcomePath(root, run.slug)
  // The folder can be gone, and what was agreed is in the record.
  if (!existsSync(path) && run.outside.hash) return run
  const command = run.outside.rollout ? `wl rollout ${run.slug}` : `wl learn ${run.slug}`
  if (!existsSync(path))
    throw new CliError(
      `${run.slug} has no ${OUTCOME_FILE} yet, so there is nothing to measure.`,
      EXIT.refused,
      `wl learn start ${run.slug} "<what it was meant to achieve>"`,
    )
  const text = readFileSync(path, 'utf8')
  const hash = bodyHash(parseSpec(text))
  if (hash === run.outside.hash) return run
  const problems = outcomeProblems(context, text)
  if (problems.length)
    throw new CliError(
      `${path} is not ready to measure:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
      EXIT.refused,
      `write it with the person, then run ${command}.`,
    )
  const { heard, reply } = requireReply(readRun(store, run.id), root, io, {
    kept: `they have not agreed to what ${OUTCOME_FILE} says and nothing is measured from it`,
    ask: 'their agreement to its Success checks',
  })
  writeRunFile(store, run.id, OUTCOME_FILE, text)
  appendEvent(store, run.id, root, {
    type: 'outcome.written',
    ...{ hash, heard },
    ...(reply ? { replyAt: reply.at } : {}),
  })
  const { rollout } = releasePlan(context)
  if (rollout && !run.rollout)
    appendEvent(store, run.id, root, {
      type: 'rollout.updated',
      rollout: startingRollout(rollout.flag),
      ...(reply ? { replyAt: reply.at } : {}),
    })
  return findRun(store, root, run.slug) ?? run
}
