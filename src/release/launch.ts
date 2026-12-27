// Launch text comes from the approved plan. The merged PR carries the person's final wording.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boardCheck } from '../board/standing.js'
import type { releaseLaunch } from '../contracts/rollout.js'
import type { Value } from '../contracts/schema.js'
import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { planFile } from '../plan/document.js'
import { ownerOf } from '../plan/initiative.js'
import { readPrdFields } from '../plan/prd-fields.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { CliError, EXIT } from '../shared/errors.js'
import { markdownSection } from '../shared/markdown-headings.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { workFolder } from '../workspace/paths.js'

export type ReleaseLaunch = Value<typeof releaseLaunch>
const NOTES = 'Launch notes'
const CHECKLIST = 'Before release'

type PlanScope = { root: string; store: string; run: RunState }
const file = ({ root, run }: PlanScope) => join(workFolder(root, run.slug), 'launch.md')

/**
 * The rollout and the messages of a change. A slice takes those of its initiative, and then its own
 * do not count.
 */
export function releasePlan({ root, store, run }: PlanScope) {
  const name = planFile(run)
  const spec = parseSpec(readRunFile(store, run.id, name) ?? '')
  const mine = readPrdFields(spec.sections)
  const runs = run.partOf ? listRuns(store, { repo: root }) : []
  const owner = ownerOf(run, runs)
  const parent = run.partOf
    ? readPrdFields(
        parseSpec(readRunFile(store, owner?.id ?? run.partOf.run, 'initiative.md') ?? '').sections,
      )
    : null
  const covered = owner?.slices?.find(({ slug }) => slug === (run.sliceSlug ?? run.slug))?.covers
    ?.flag
  // An older approved slice can still declare the parent's flag. The initiative owns its rollout
  // even when that recorded spec would otherwise override it.
  const inherits =
    parent?.rollout &&
    [covered, spec.frontMatter.flag, mine.rollout?.flag].some(
      (flag) => flag === parent.rollout?.flag || `flag.${flag}` === parent.rollout?.flag,
    )
  return {
    spec,
    inherited: Boolean(inherits),
    /** Whose rollout and launch it inherits. */
    owner: owner?.slug ?? run.partOf?.slug,
    ignoredRollout: Boolean(inherits && mine.rollout),
    rollout: inherits ? parent.rollout : mine.rollout,
    launch: inherits ? parent.launch : mine.launch,
  }
}

/**
 * The file with the notes for each audience, or null when the plan has none. One that is already
 * there is left as the person has it.
 */
export function prepareLaunch(scope: PlanScope): string | null {
  const { launch, spec } = releasePlan(scope)
  if (!launch.length) return null
  const path = file(scope)
  if (!existsSync(path)) {
    const goal = (spec.sections.get('Goal') ?? spec.title).trim()
    const notes = launch.flatMap(({ audience, channel, message }) => [
      `### ${audience}`,
      '',
      message ?? `${goal}\n\nChannel: ${channel}.`,
      '',
    ])
    writeFileSync(path, ['# Launch notes', '', ...notes].join('\n'))
  }
  return path
}

/** What the pull request says of the launch, or null. Refuses when the notes are missing. */
export function launchForPr(scope: PlanScope): ReleaseLaunch | null {
  const { launch, rollout, spec } = releasePlan(scope)
  const board = boardCheck(scope)
  if (!launch.length && !rollout && !board) return null
  const path = file(scope)
  let notes: string | null = null
  if (launch.length) {
    if (existsSync(path))
      notes = readFileSync(path, 'utf8')
        .replace(/^# Launch notes\s*/, '')
        .trim()
    if (!notes)
      throw new CliError(
        'The launch plan needs launch.md beside the spec.',
        EXIT.refused,
        `run wl build finish ${scope.run.slug}, then review the launch notes before opening the pull request.`,
      )
  }
  const first = rollout?.steps[0]
  const manual = criterionLines(spec.sections.get(SUCCESS) ?? '').filter((line) =>
    parseSuccessCriterion(line)?.checks.some(({ kind }) => kind === 'person'),
  )
  const items = [
    ...(board ? [board] : []),
    ...(rollout && first ? [`Set ${rollout.flag} to ${first.exposure}%.`] : []),
    ...launch.map(
      ({ audience, channel }) => `Send the launch message to ${audience} via ${channel}.`,
    ),
    ...manual.map((line) => parseSuccessCriterion(line)?.text || line),
  ]
  return { notes, checklist: items.map((text) => ({ text, checked: false })) }
}

/** The launch as it is in a description, where the person may have changed it, or null. */
export function readLaunch(body: string | null): ReleaseLaunch | null {
  const notes = markdownSection(body ?? '', NOTES)
  const release = markdownSection(body ?? '', CHECKLIST)
  if (notes === undefined && release === undefined) return null
  const checklist = (release ?? '').split('\n').flatMap((line) => {
    const [, mark, text] = /^- \[([ xX])\] (.+)$/.exec(line.trim()) ?? []
    return text ? [{ text, checked: mark !== ' ' }] : []
  })
  return { notes: notes || null, checklist }
}

/** The launch as sections of a description. */
export function launchLines(launch: ReleaseLaunch | null | undefined): string[] {
  return launch
    ? [
        ...(launch.notes ? [`## ${NOTES}`, '', launch.notes, ''] : []),
        `## ${CHECKLIST}`,
        '',
        ...launch.checklist.map(({ text, checked }) => `- [${checked ? 'x' : ' '}] ${text}`),
        '',
      ]
    : []
}

/** The text for one audience, or null. */
export function draftFor(notes: string | null | undefined, audience: string): string | null {
  const blocks = (notes ?? '').split(/^#{3,6}\s+(.+?)\s*$/m)
  const index = blocks.findIndex((heading, at) => at % 2 === 1 && heading === audience)
  return index < 0 ? null : blocks[index + 1]?.trim() || null
}
