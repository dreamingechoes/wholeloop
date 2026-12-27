// Release notes built only from what wl recorded (#89): the why, the goal, what was verified and
// what the reviewer confirmed in the pull request (#98), never a summary written from memory.
// Pure, so the text is tested.

import { BOARD_NOTES, boardNotes } from '../board/standing.js'
import type { Commit } from '../build/changes.js'
import { personCheckLines } from '../confirm/evidence.js'
import { proposedLines } from '../goal/lines.js'
import { CHECKPOINT_NOTES, checkpointNotes } from '../learn/impact.js'
import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { type SliceOf, sliceLine } from '../plan/initiative.js'
import type { Spec } from '../plan/spec.js'
import { ROLLOUT_NOTES, rolloutNotes } from '../rollout/notes.js'
import { unwrap } from '../shared/text.js'
import type { RunState } from '../state/run-state.js'
import { launchLines, type ReleaseLaunch } from './launch.js'
import { type Confirmation, readableEvidence, verifiedLines } from './review.js'

interface ReleaseInput {
  title: string
  spec: Spec
  run: RunState
  url: string
  host?: 'github' | 'gitlab'
  merge: { commit: string; at: string }
  followUps: Commit[]
  launch?: ReleaseLaunch | null
  /** The released change this one iterates on or removes (#97), as its own notes named it. */
  earlier?: { title: string; commit: string | null; decision: 'iterate' | 'remove' } | null
  /** The reviewer's boxes for the criteria wl did not verify; without them none is confirmed. */
  reviewed?: Confirmation[]
  /** The initiative this change is a slice of, and its place in it (#138). */
  slice?: SliceOf | null
  /** Where the team follows the launch (#496). */
  board?: RunState['board']
}

/** The whole document. A part about which nothing was recorded is left out. */
export function releaseNotes({
  title,
  spec,
  run,
  url,
  host,
  merge,
  followUps,
  launch,
  earlier,
  reviewed = [],
  slice = null,
  board,
}: ReleaseInput): string {
  const steps = rolloutNotes(run.rollout)
  const checkpoints = checkpointNotes(run.checkpoints?.history ?? [])
  const criteria = run.lastCheck?.criteria ?? []
  const verified = verifiedLines(criteria)
  const checked = new Set(
    criterionLines(spec.sections.get('Acceptance criteria') ?? '')
      .filter((line) => run.confirmations?.some(({ criterion, met }) => criterion === line && met))
      .map((line) => parseSuccessCriterion(line)?.text),
  )
  const open = criteria.filter(
    (criterion) => criterion.status !== 'passed' && !checked.has(criterion.text),
  )
  const confirmed = (text: string) => reviewed.find((item) => item.text === text)
  const yes = open.filter((criterion) => confirmed(criterion.text)?.confirmed)
  const no = open.filter((criterion) => !confirmed(criterion.text)?.confirmed)
  const reason = (text: string) => {
    const why = confirmed(text)?.reason
    return why ? ` (${why})` : ''
  }
  return [
    `# ${title}`,
    '',
    ...(slice ? [sliceLine(slice), ''] : []),
    ...(earlier
      ? [
          `${earlier.decision === 'iterate' ? 'Iterates on' : 'Removes'} ${earlier.title}${earlier.commit ? `, merged as ${earlier.commit.slice(0, 7)}` : ''}.`,
          '',
        ]
      : []),
    // A guidance change says which lesson it adopts, so the line's origin stays visible (#117).
    ...(run.lesson
      ? [`Adopts the lesson: ${run.lesson.finding} Seen in ${run.lesson.runs.join(', ')}.`, '']
      : []),
    run.why ? unwrap(run.why) : (spec.sections.get('Goal') ?? ''),
    '',
    `Merged${host === 'gitlab' ? ' merge request' : ''} as ${merge.commit.slice(0, 7)} on ${merge.at.slice(0, 10)}: ${url}${run.tracker?.url ? `. Tracker: ${run.tracker.url}.` : run.issue ? `. Closes #${run.issue}.` : ''}`,
    '',
    '## What changes',
    spec.sections.get('Goal') ?? '',
    '',
    ...proposedLines(run),
    ...(verified.length ? ['## Verified by wl', ...verified, ''] : []),
    ...(yes.length
      ? ['## Confirmed by the reviewer', ...yes.map((item) => `- ${item.text}`), '']
      : []),
    ...(no.length
      ? [
          '## Not confirmed',
          ...no.map(
            (item) => `- ${item.text} — ${readableEvidence(item.evidence)}${reason(item.text)}`,
          ),
          '',
        ]
      : []),
    ...(followUps.length
      ? [
          '## Follow-ups',
          ...followUps.map((commit) => `- ${commit.sha.slice(0, 7)} ${commit.subject}`),
          '',
        ]
      : []),
    `Approvals: ${run.approvals ?? 'spec-and-result'}. Verify: ${run.verify ?? 'standard'}.`,
    '',
    ...(run.confirmations?.length
      ? ['## Checked by the person', ...personCheckLines(run.confirmations), '']
      : []),
    ...launchLines(launch),
    ...(board?.url ? [`## ${BOARD_NOTES}`, '', ...boardNotes(board), ''] : []),
    ...(steps.length ? [`## ${ROLLOUT_NOTES}`, '', ...steps, ''] : []),
    ...(checkpoints.length ? [`## ${CHECKPOINT_NOTES}`, '', ...checkpoints] : []),
  ].join('\n')
}
