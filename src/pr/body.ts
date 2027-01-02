// The pull request description: why the change was made, what changed, how each criterion is
// covered and what the checks proved (#32). The spec is not committed (#6), so the description
// carries it in full for the reviewer. It never claims more than wl recorded.

import { ALTERS, alteredLine } from '../build/altered.js'
import type { Attention } from '../build/attention.js'
import type { Commit, FileChange } from '../build/changes.js'
import { checksChangedLine } from '../build/check-changes.js'
import { formatCriteria } from '../build/criteria.js'
import { exactLines } from '../build/exact.js'
import { proposedLines } from '../goal/lines.js'
import { checkedByPerson, criterionLines, parseCriterion } from '../plan/criteria.js'
import { agreedLine, plain } from '../plan/proposal.js'
import { UNREAD } from '../plan/reserved.js'
import { type Spec, SUCCESS } from '../plan/spec.js'
import { decidedAlone } from '../plan/tracker-questions.js'
import { decisionLine } from '../policy/decision.js'
import { launchLines, type ReleaseLaunch } from '../release/launch.js'
import { gateMarkdown, lateMarkdown } from '../review/gate-lines.js'
import { movedLine } from '../run/escalation.js'
import { replannedLines } from '../run/replan.js'
import { codeLabel, unwrap } from '../shared/text.js'
import type { RehearsalResult } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { parseSummary, TRY } from './summary.js'

export interface PullRequest {
  spec: Spec
  specText: string
  run: RunState
  trackerReference?: string
  files: FileChange[]
  others: Commit[]
  /** Parts of the change beyond what the spec describes (#39). */
  attention?: Attention[]
  /** Commits wl made on the branch before the change, such as the one declaring the checks. */
  setup?: (Commit & { description?: string })[]
  /** Other builds whose pull requests carry the same settings commit (#259). */
  shared?: { slug: string; branch: string }[]
  /** Follow-up commits after the first build commit, oldest first (#76, #82). */
  followUps?: Commit[]
  replacements?: string[]
  beforeChange?: RehearsalResult[]
  launch?: ReleaseLaunch | null
  /** What the build wrote for the reviewer (#562). Without it, the reason of the commit is shown. */
  summary?: string | null
  /** The rules that the builder did not see (#682). */
  reserved?: { text: string; passed: boolean; accepted?: string }[]
}

/** Who wrote the reserved checks, when that says how much they are worth (#684). */
const reservedNotes = ({ reserved, reservedWritten }: RunState): string[] => {
  const notes = [
    ...(reserved?.by ? [UNREAD] : []),
    ...(reservedWritten?.count && reservedWritten.sameModel
      ? ['The model that wrote them could also build this change.']
      : []),
  ]
  return notes.length ? ['', notes.join(' ')] : []
}

const STATUS: Record<string, string> = {
  A: 'added',
  D: 'deleted',
  M: 'modified',
  T: 'type changed',
}

function describeFile({ path, status, insertions, deletions }: FileChange): string {
  const kind = STATUS[status] ?? 'changed'
  const lines =
    insertions === null || deletions === null
      ? 'binary'
      : [insertions ? `+${insertions}` : '', deletions ? `-${deletions}` : '']
          .filter(Boolean)
          .join(' ')
  return `- \`${path}\`: ${kind}${lines ? `, ${lines}` : ''}`
}

/**
 * A criterion the reviewer has to check: one the person checks, or one whose checks wl cannot
 * read, such as in a spec approved before #36. Doubt goes to the reviewer, never to the checks.
 */
export function forReviewer(line: string): boolean {
  const criterion = parseCriterion(line)
  return criterion ? checkedByPerson(criterion) : true
}

/** Said before the results, because a reviewer has to know whose criteria these are (#546). */
function criteria(spec: Spec, run: RunState): string[] {
  const [heading = '', ...rest] = criteriaResults(spec, run)
  return run.criteria ? [heading, ...originLines(run.criteria), '', ...rest] : [heading, ...rest]
}

function originLines(agreed: NonNullable<RunState['criteria']>) {
  const answered = (agreed.lines ?? []).filter(({ from }) => from === 'answer')
  return [
    agreedLine(agreed),
    ...(answered.length
      ? [
          'These come from an answer of the person:',
          ...answered.map(({ text }) => `- ${plain(text)}`),
        ]
      : []),
  ]
}

function criteriaResults(spec: Spec, run: RunState): string[] {
  const results = run.lastCheck?.criteria
  if (results?.length) {
    // Recorded results (#38): what wl verified is ticked with its evidence, and only what it could
    // not verify is left to the reviewer.
    const verified = results.filter((result) => result.status === 'passed')
    const lines = criterionLines(spec.sections.get('Acceptance criteria') ?? '')
    const confirmed = results.filter((result) => {
      if (result.status !== 'person') return false
      const matches = lines.filter((line) => parseCriterion(line)?.text === result.text)
      return (
        matches.length === 1 &&
        run.confirmations?.some((check) => check.met && check.criterion === matches[0])
      )
    })
    const open = results.filter(
      (result) => result.status !== 'passed' && !confirmed.includes(result),
    )
    return [
      '## Acceptance criteria',
      ...(verified.length
        ? [
            '### Verified by wl',
            ...verified.map((result) => `- [x] ${result.text} — ${result.evidence}`),
            '',
          ]
        : []),
      ...(confirmed.length
        ? [
            '### Checked by the person',
            ...confirmed.map(
              (result) =>
                `- [x] ${result.text} — ${result.evidence.replace(/for the person(?:, [^;]*)?/g, 'checked by the person')}`,
            ),
            '',
          ]
        : []),
      ...(open.length
        ? [
            '### For the reviewer',
            ...open.map(
              (result) =>
                `- [ ] ${result.text} — ${result.status === 'person' ? result.evidence : `not verified by wl: ${result.evidence}`}`,
            ),
            '',
          ]
        : []),
    ]
  }
  return legacyCriteria(spec)
}

/** For a build checked before #38, which recorded no results per criterion. */
function legacyCriteria(spec: Spec): string[] {
  const all = criterionLines(spec.sections.get('Acceptance criteria') ?? '')
  const forPerson = all.filter(forReviewer)
  const byChecks = all.filter((criterion) => !forReviewer(criterion))
  // Criteria covered by the checks are listed without checkboxes: wl does not verify them one by
  // one yet, so ticking them would claim more than it knows, and leaving them unticked would
  // suggest the reviewer has to.
  return [
    '## Acceptance criteria',
    ...(forPerson.length
      ? ['### For the reviewer', ...forPerson.map((criterion) => `- [ ] ${criterion}`), '']
      : []),
    ...(byChecks.length
      ? ['### Covered by the checks', ...byChecks.map((criterion) => `- ${criterion}`), '']
      : []),
  ]
}

function attempts(run: RunState): string {
  const last = run.history.at(-1)
  // A follow-up counts its attempts afresh (#83), so each part speaks of its own.
  const label = (followUp: number) => (followUp ? ` of follow-up ${followUp}` : '')
  const failed = run.history
    .filter((attempt) => !attempt.passed)
    .map(
      (attempt) =>
        `Attempt ${attempt.attempt}${label(attempt.followUp)} failed: ${attempt.failing.join(', ')}.`,
    )
  return [
    last
      ? `Passed on attempt ${last.attempt} of ${run.limit ?? last.attempt}${label(last.followUp)}.`
      : '',
    ...failed,
    run.headless?.movedUp ? movedLine(run.headless.movedUp) : '',
    run.baseline?.passed ? 'The base passed the same checks before the change.' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

// Which approvals took place, as the repository's setting decided them (#56). wl cannot tell who
// ran a command, so this states the setting the build ran under, not a claim about a person.
const APPROVALS: Record<string, string> = {
  'spec-and-result': 'The person approved the spec, and the result before the commit.',
  spec: "The person approved the spec. The result was committed without a separate approval, as this repository's approvals setting (spec) allows, once the checks and every automatic criterion passed.",
  none: "Planned, built and opened without a person's approval, as this repository's approvals setting (none) allows. It stays a draft until a person reviews it.",
}

// How far the agent verified beyond what wl recorded (#74), so the reviewer knows what is left.
const VERIFIED: Record<string, string> = {
  criteria: 'criteria: the agent relied on what wl recorded and left the rest to the reviewer.',
  standard:
    'standard: the agent also built or ran the project where a criterion needed it, without a browser.',
  thorough:
    'thorough: the agent also looked at visual changes in a browser where a criterion needed it.',
}

/**
 * The spec's criteria as plain bullets (#98). GitHub counts every task box in a body, so the copy
 * of the spec would otherwise leave a fully reviewed pull request with open tasks; the only boxes
 * are the reviewer's. Lines inside code fences are examples and stay as written.
 */
export function withoutTaskBoxes(text: string): string {
  let fenced = false
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line)) fenced = !fenced
      return fenced ? line : line.replace(/^(\s*)- \[[ xX]\] /, '$1- ')
    })
    .join('\n')
}

/** The spec's own section, as the agent wrote it when the work changed the issue's terms (#53). */
const DIFFERENCES = 'Differences from the issue'

/** Beside "What changes", the list of files needs a name that says what it is. */
export const FILES = 'Changed files'

/**
 * What the build wrote for the reviewer. Task boxes are taken out, because a box says that
 * something was checked.
 */
export function summaryLines(written: string): string[] {
  const { lead, sections } = parseSummary(withoutTaskBoxes(written))
  return [
    lead,
    '',
    ...sections.flatMap(({ title, text }) =>
      text
        ? [
            `## ${title}`,
            // Nothing here was run, and the criteria below say what was.
            ...(title === TRY ? ['Steps for the reviewer. `wl` did not run them.', ''] : []),
            text,
            '',
          ]
        : [],
    ),
  ]
}

/** In sight, because it tells the reviewer that nobody may have looked before them. */
function decidedLine(decisions: NonNullable<RunState['policyDecisions']>): string[] {
  const alone = decisions.filter(({ replaced }) => !replaced).map(({ point }) => point)
  return alone.length ? [`Decided by a policy, and not by a person: ${alone.join(', ')}.`] : []
}

function reservedLines(run: RunState, reserved: NonNullable<PullRequest['reserved']>) {
  return reserved.length
    ? [
        '### Checks that the builder did not see',
        ...reserved.map(
          ({ text, passed, accepted }) =>
            `- [${passed ? 'x' : ' '}] ${text}${accepted ? ` — failed, and the person took the change: ${plain(accepted)}` : ''}`,
        ),
        ...reservedNotes(run),
        '',
      ]
    : run.reservedWritten && !run.reserved
      ? [
          '### Checks that the builder did not see',
          'There are none. A model looked for them, and none of what it wrote could be used.',
          '',
        ]
      : []
}

/** Where the turns ran, when a person chose an environment for them (#609). */
function placeLines(run: RunState): string[] {
  const turns = (run.headless?.turns ?? []).filter(({ client }) => client)
  const places = [...new Set(turns.map(({ environment }) => environment ?? 'local'))]
  // Who reads it did not see the grant, and cannot know it in any other way.
  const open = places.includes('local')
    ? [
        'Its turns worked without walls, so they could reach what the person who let them work can.',
        '',
      ]
    : []
  if (places.every((place) => place === 'local')) return open
  return [
    ...open,
    `Turns ran in: ${places.join(', ')}. The commit hooks of the repository did not run, because their code can be part of the change.`,
    '',
  ]
}

/** The whole description, from what was recorded. */
export function pullRequestBody({
  spec,
  specText,
  run,
  files,
  others,
  attention = [],
  reserved = [],
  setup = [],
  shared = [],
  followUps = [],
  replacements = [],
  beforeChange,
  launch,
  trackerReference,
  summary,
}: PullRequest): string {
  const checks = run.lastCheck?.checks ?? []
  const altered = run.lastCheck?.altered ?? []
  const look = attention.filter(({ path }) => !altered.some((item) => item.path === path))
  const chosen = decidedAlone(spec)
  const differences = spec.sections.get(DIFFERENCES)?.trim()
  const tracked = trackerReference ?? (run.tracker?.url ? `Refs ${run.tracker.url}` : undefined)
  const closes = !run.tracker && run.issue ? `Closes #${run.issue}` : tracked
  const reason = run.why ? unwrap(run.why) : (spec.sections.get('Goal') ?? '')
  return [
    ...(summary
      ? [...(closes ? [closes, ''] : []), ...summaryLines(summary)]
      : [reason, '', ...(!run.tracker && closes ? [closes, ''] : [])]),
    // Right after the issue link, so a reviewer who knows the issue sees first where it differs.
    ...(differences ? [`## ${DIFFERENCES}`, differences, ''] : []),
    ...(chosen.length
      ? [
          '## Decided without the person',
          'Nobody was there to answer these questions. Change a choice before merging if it is not the right one:',
          ...chosen.map((line) => `- ${line}`),
          '',
        ]
      : []),
    ...(run.replanned
      ? [
          '## The spec changed during the build',
          'The review of the build found this, and the first spec did not let it be corrected:',
          ...replannedLines(run.replanned).map((line) => `- ${line}`),
          '',
        ]
      : []),
    ...(files.length
      ? [summary ? `## ${FILES}` : '## Changes', ...files.map(describeFile), '']
      : []),
    ...proposedLines(run),
    ...criteria(spec, run),
    ...reservedLines(run, reserved),
    ...(run.taskNote ? [`**Task:** ${run.taskNote}`, ''] : []),
    ...(altered.length
      ? ['### How it is checked', ALTERS, ...altered.map((item) => `- ${alteredLine(item)}`), '']
      : []),
    ...(look.length
      ? [
          '### Worth a look',
          'These parts of the change go beyond what the spec describes:',
          ...look.map((item) => `- \`${item.path}\`: ${item.reason}`),
          '',
        ]
      : []),
    '## Checks',
    ...(checks.some(({ location }) => location)
      ? [
          `Checks ran in: ${[...new Set(checks.map(({ location }) => location ?? 'local'))].join(', ')}`,
          '',
        ]
      : []),
    ...placeLines(run),
    '| Check | Result |',
    '| --- | --- |',
    ...checks.map((check) => `| ${check.name} | ${check.passed ? 'passed' : 'failed'} |`),
    '',
    ...(run.lastCheck ? exactLines(run.lastCheck).flatMap((line) => [line, '']) : []),
    ...(run.lastCheck?.checksChanged ? [checksChangedLine(run.lastCheck.checksChanged), ''] : []),
    attempts(run),
    '',
    ...(replacements.length
      ? ['## Reader changes', '', ...replacements.map((line) => `- ${codeLabel(line)}`), '']
      : []),
    ...gateMarkdown(run.gate, run.committedTree),
    ...lateMarkdown(run.planReviews?.reviews.at(-1)?.aside ?? [], 'the plan'),
    ...(beforeChange?.length
      ? [
          '## Success',
          ...criterionLines(spec.sections.get(SUCCESS) ?? '').map((line) => `- ${line}`),
          '',
          '### Before the change',
          '',
          ...formatCriteria(beforeChange)
            .slice(1)
            .flatMap((line) => line.split('\n').map((part) => `    ${part}`)),
          '',
        ]
      : []),
    ...(run.confirmations?.length
      ? [
          '## Person checks',
          ...run.confirmations.map(
            (check) =>
              `- ${check.criterion} — ${check.met ? 'met' : 'not met'} (${check.evidence}): ${check.note.replaceAll('\n', '\n    ')}`,
          ),
          '',
        ]
      : []),
    ...launchLines(launch),
    ...(followUps.length
      ? [
          '## Follow-ups',
          'Commits after the first one, each through the same checks and criteria:',
          ...followUps.map((commit) => `- ${commit.sha.slice(0, 7)} ${commit.subject}`),
          '',
        ]
      : []),
    ...(setup.length
      ? [
          '## Set up by wl',
          ...setup.map(
            (commit) =>
              `- ${commit.sha.slice(0, 7)} ${commit.subject}: ${commit.description ?? 'declares the checks wl ran'}, committed apart so it never mixes with the change.`,
          ),
          ...shared.map(
            ({ branch }) =>
              `- The same settings are committed on \`${branch}\`: whichever pull request merges second no longer shows them.`,
          ),
          '',
        ]
      : []),
    ...(others.length
      ? [
          '## Also on this branch',
          'These commits are not part of the approved spec:',
          ...others.map((other) => `- ${other.sha.slice(0, 7)} ${other.subject}`),
          '',
        ]
      : []),
    ...(run.policyDecisions?.length
      ? [
          '## Policy decisions',
          ...decidedLine(run.policyDecisions),
          '',
          '<details><summary>What each decision was based on</summary>',
          '',
          ...run.policyDecisions.map(
            (record) =>
              `- ${decisionLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
          ),
          '',
          '</details>',
        ]
      : [
          `**Approvals:** ${APPROVALS[run.approvals ?? 'spec-and-result'] ?? APPROVALS['spec-and-result']}`,
        ]),
    '',
    ...(run.verify && VERIFIED[run.verify] ? [`**Verify:** ${VERIFIED[run.verify]}`, ''] : []),
    '<details><summary>Full spec</summary>',
    '',
    withoutTaskBoxes(specText.trim()),
    '',
    '</details>',
    '',
    ...(run.maintenance
      ? [`Proposed by the maintenance routine ${run.maintenance.routine}.`, '']
      : []),
    ...(run.signal ? [`Corrects \`${run.signal.item}\` of \`${run.signal.source}\`.`, ''] : []),
    ...(run.tracker && tracked && !summary ? [tracked, ''] : []),
  ].join('\n')
}
