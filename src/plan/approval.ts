// What the person approves, printed by wl plan check once the file exists, so the session can ask
// for approval by pointing to it instead of writing the spec out again in its reply (#294).
import { createHash } from 'node:crypto'
import type { Value } from '../contracts/schema.js'
import type { reservedPlan } from '../contracts/shared.js'
import { parseTarget, TARGET_FORMS } from '../metrics/value.js'
import { type PlannedDifficulty, plannedLine } from '../run/planned-model.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { RunEvent } from '../state/events.js'
import { criterionLines } from './criteria.js'
import { acceptanceItems } from './prd.js'
import { baselineProblem, baselineValue, readPrdFields } from './prd-fields.js'
import { scopePlans } from './scopes.js'
import { parseSpec } from './spec.js'

export interface Approval {
  file: string
  goal: string
  /** As written, without their checkboxes; empty for an initiative, whose slices are the file. */
  criteria: string[]
  /** Lines the spec marks as assumptions for the build to check first. */
  assumptions: string[]
  questions: string[]
  baselines?: string[]
  /** The targets that no reading could be compared with. A person can still judge them. */
  targets?: string[]
  /** The metrics whose tool this client does not have, so nobody could read them after the release. */
  unconnected?: string[]
  /** Each scope with what will say whether it worked, and its flag. */
  scopes?: string[]
  /** The level of the change, or of each slice that has one, with the model that builds it. */
  difficulty?: PlannedDifficulty[]
  reserved?: Value<typeof reservedPlan>
}

/**
 * What an approval is tied to. It is the whole file, because the front matter can change the issue
 * or the type of the work too.
 */
export const approvalHash = (text: string) => createHash('sha256').update(text).digest('hex')

/** Whether this is the text that the last check read. */
export function isRequested(
  events: readonly RunEvent[],
  text: string,
  changed: boolean,
  /** The reserved checks of now, which have to be the ones that it read too. */
  reserved?: string | null,
): boolean {
  const recent = [...events].reverse()
  const request = recent.findIndex((event) => event.type === 'plan.checked' && event.approvalHash)
  // Older runs and terminal workflows may have no recorded request. Reserved checks are newer than both.
  if (request < 0) return !(changed && reserved)
  const event = recent[request]
  if (event?.type !== 'plan.checked') return true
  const previous = recent.findIndex(({ type }) => type === 'plan.approved')
  return previous < 0 || request < previous
    ? event.approvalHash === approvalHash(text) &&
        (reserved === undefined || (event.reserved ?? null) === reserved)
    : !changed
}

/**
 * Refuses an approval when the text, or its reserved checks, are not the ones that were shown to
 * the person.
 */
export function requireRequestedPlan(
  events: readonly RunEvent[],
  slug: string,
  text: string,
  changed: boolean,
  reserved: string | null = null,
): void {
  if (!isRequested(events, text, changed, reserved))
    throw new CliError(
      'The plan has changed since it was shown for approval.',
      EXIT.refused,
      `run wl plan check ${slug} to show the person the current document before asking again.`,
    )
}

const items = (section: string | undefined) =>
  (section ?? '')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s*/, '').trim())
    .filter(Boolean)

/**
 * What the person has to know to approve a plan, taken from its text and never from what a session
 * says of it.
 */
export function approvalOf(text: string, file: string): Approval {
  const spec = parseSpec(text)
  // The spec guide asks for assumptions wherever they arise, mostly in Context, so they are found
  // by what they say rather than by a section of their own.
  const assumptions = [...spec.sections]
    .filter(([name]) => name !== 'Goal' && name !== 'Open questions')
    .flatMap(([, body]) => items(body))
    .filter((line) => /\bassum(?:e|es|ed|ing|ption|ptions)\b/i.test(line))
  const { metrics } = readPrdFields(spec.sections)
  const baselines = metrics.map((row) => {
    const value = baselineValue(row.baseline)
    return (
      baselineProblem(row) ??
      (value
        ? `${row.metric}: ${value.value}${value.unit ? ` ${value.unit}` : ''} (${row.baseline})`
        : `${row.metric}: no written comparison value (${row.baseline})`)
    )
  })
  const targets = metrics.flatMap(({ metric, target }) =>
    parseTarget(target)
      ? []
      : [
          `${metric}: wl cannot read "${target}", so only a person can judge it. It reads ${TARGET_FORMS}.`,
        ],
  )
  const scopes = scopePlans(spec).map(
    ({ scope: { slug, delivers, metrics, flag } }) =>
      `${slug}: ${delivers} Measured by ${metrics.join(', ') || 'nothing of its own'}; ${flag ?? 'no flag'}.`,
  )
  return {
    file,
    ...(scopes.length ? { scopes } : {}),
    ...(baselines.length ? { baselines } : {}),
    ...(targets.length ? { targets } : {}),
    goal: (spec.sections.get('Goal') ?? '').replace(/\s+/g, ' ').trim(),
    criteria: spec.sections.has('Acceptance')
      ? acceptanceItems(spec.sections.get('Acceptance') ?? '')
      : criterionLines(spec.sections.get('Acceptance criteria') ?? ''),
    assumptions,
    questions: items(spec.sections.get('Open questions')),
  }
}

/** Their number, and what is different since the approval. The rules come only for the person. */
function reservedApproval(reserved: Approval['reserved']): string[] {
  if (!reserved) return []
  const { count, changes, rules } = reserved
  const parts = changes
    ? (['added', 'changed', 'removed'] as const).flatMap((kind) =>
        changes[kind] ? [`${changes[kind]} ${kind}`] : [],
      )
    : []
  return [
    `Reserved checks: ${count}${parts.length ? `. Since the approval: ${parts.join(', ')}` : ''}`,
    ...(rules
      ? (['added', 'changed', 'removed'] as const).flatMap((kind) =>
          rules[kind].map((rule) => `- ${kind}: ${rule}`),
        )
      : []),
  ]
}

/**
 * What the person has to know to approve a plan, for a terminal. What the plan does not have takes
 * no line.
 */
export function approvalLines(approval: Approval): string[] {
  const list = (title: string, lines: string[], mark: (index: number) => string) =>
    lines.length ? [`${title}:`, ...lines.map((line, index) => `${mark(index)} ${line}`)] : []
  return [
    `To approve: ${approval.file}`,
    `Goal: ${approval.goal}`,
    ...(approval.difficulty?.length === 1 && !approval.difficulty[0]?.slug
      ? approval.difficulty.map((planned) => `Difficulty: ${plannedLine(planned)}`)
      : list('Difficulty', (approval.difficulty ?? []).map(plannedLine), () => '-')),
    ...list('Criteria', approval.criteria, (index) => `${index + 1}.`),
    ...reservedApproval(approval.reserved),
    ...list('Scopes', approval.scopes ?? [], () => '-'),
    ...list('Baselines', approval.baselines ?? [], () => '-'),
    ...list('Targets', approval.targets ?? [], () => '-'),
    ...list('Not connected', approval.unconnected ?? [], () => '-'),
    ...list('Assumptions', approval.assumptions, () => '-'),
    ...list('Open questions', approval.questions, () => '-'),
  ]
}
