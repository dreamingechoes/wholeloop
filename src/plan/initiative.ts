// An initiative: work larger than one change, planned as ordered slices that are each built as a
// change of their own (#138). Pure, so plan, status and release agree on what a slice is.
import type { Slice } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { isLevel, reasonLine } from './difficulty.js'
import { isWorkType, slugProblem, typeProblem } from './naming.js'
import { parseCoverage } from './slice-coverage.js'
import { placeholderLine, placeholderProblem, type Spec } from './spec.js'

export const MIN_SLICES = 2
const MEASURES = 'measures'
export const MAX_SLICES = 7

const SLICE_LINE = /^-\s*\[[ xX]\]\s+(\S+)\s+\(([^)]*)\):\s*(.*)$/

/** What a slice can say on the indented lines under it. */
const DETAIL = /^\s*(Covers|Why(?: (?:easy|normal|hard))?|Leaves out|Risk):/i
const NOTES = { why: 'Why', leavesOut: 'Leaves out', risk: 'Risk' } as const
/** A long line that an editor wrapped. Only these are prose, so only these can go on. */
const PROSE = /^\s*(?:Why|Leaves out|Risk):/i
const WRAPPED = /^\s+[^\s\-*]/

/** The lines that give an issue its context. Each one is optional, and none of them is a requirement. */
function notesOf(under: readonly string[]) {
  const found = Object.entries(NOTES).map(([key, label]) => ({
    key,
    label,
    texts: under.flatMap(
      (line) => new RegExp(`^\\s+${label}:\\s*(.*)$`, 'i').exec(line)?.[1]?.trim() ?? [],
    ),
  }))
  return {
    notes: Object.fromEntries(
      found.flatMap(({ key, texts: [text] }) => (text ? [[key, text]] : [])),
    ) as Partial<Record<keyof typeof NOTES, string>>,
    // An empty line or a second one would be lost without a word.
    wrong: found
      .filter(({ texts }) => texts.length > 1 || texts[0] === '')
      .map(({ label }) => label),
  }
}

const isEmpty = (text: string | undefined) =>
  !text?.trim() || /^(none|n\/a|-)\.?$/i.test(text.trim())

/** The slices listed under ## Slices, and every line that is not one. */
export function parseSlices(section: string): { slices: Slice[]; problems: string[] } {
  const slices: Slice[] = []
  const problems: string[] = []
  const lines = section.split('\n')
  const read = new Set<number>()
  let number = 0
  lines.forEach((raw, index) => {
    const line = raw.trim()
    if (!line.startsWith('-')) return
    number++
    const match = SLICE_LINE.exec(line)
    const [, slug = '', inside = '', delivers = ''] = match ?? []
    const [type = '', ...all] = inside.split(',').map((part) => part.trim())
    const scopes = all.flatMap((part) => /^in\s+(\S+)$/.exec(part)?.[1] ?? [])
    const parts = all.filter((part) => !/^in\s+\S+$/.test(part))
    // "measures" marks the slice that delivers the framed problem's success measure (#258). No
    // slug is one word, so it cannot be taken for a slice named after "after".
    const measures = parts.includes(MEASURES)
    const levels = parts.filter(isLevel)
    const rest = parts.filter((part) => part !== MEASURES && !isLevel(part))
    // A slug has two words at least, so one word alone was meant as the difficulty.
    const unknown = rest[0] && /^[a-z]+$/i.test(rest[0]) ? rest[0] : undefined
    if (match && unknown) {
      problems.push(
        `Slice ${number}: ${JSON.stringify(unknown)} is not a difficulty. Use easy, normal or hard, or ${MEASURES} on the slice that delivers the success measure.`,
      )
      return
    }
    const after = parseAfter(rest)
    if (
      !match ||
      !delivers.trim() ||
      after === undefined ||
      scopes.length > 1 ||
      levels.length > 1
    ) {
      problems.push(
        `Slice ${number} must read - [ ] <slug> (<type>): <what it delivers>, or (<type>, after <slug>) or (<type>, after none), with ", ${MEASURES}" on the slice that delivers the success measure, such as - [ ] signup-form (feat): Readers can subscribe from any post.`,
      )
      return
    }
    const bad = slugProblem(slug) ?? (isWorkType(type) ? null : typeProblem(type))
    const under: string[] = []
    for (let next = index + 1; WRAPPED.test(lines[next] ?? ''); next++) {
      const text = lines[next] ?? ''
      if (DETAIL.test(text)) under.push(text)
      else if (PROSE.test(under.at(-1) ?? '')) under.push(`${under.pop()} ${text.trim()}`)
      else break
      read.add(next)
    }
    const covering = under.flatMap((text) => /^\s+Covers:\s*(.*)$/i.exec(text)?.[1] ?? [])
    const coverLine = covering[0]
    const level = levels[0]
    const reasons = under.flatMap((text) => reasonLine(text) ?? [])
    const reason = reasons[0]
    if (covering.length > 1 || reasons.length > 1 || (reason && reason.level !== level))
      problems.push(
        `Slice ${number} needs at most one Covers line and one line with the reason for its own difficulty, such as (feat, hard) with Why hard: <reason>.`,
      )
    const { notes, wrong } = notesOf(under)
    if (wrong.length)
      problems.push(
        `Slice ${number} needs one line with text for ${wrong.join(' and ')}, or none at all.`,
      )
    const covers = coverLine === undefined ? undefined : parseCoverage(coverLine)
    if (bad) problems.push(`Slice ${number}: ${bad}`)
    else {
      if (covers === null)
        problems.push(
          `Slice ${number} has an invalid Covers line. Use acceptance <numbers>, instruments <metrics> or adds flag <name>, separated by semicolons.`,
        )
      slices.push({
        slug,
        type: type as Slice['type'],
        delivers: delivers.trim(),
        ...(scopes[0] ? { scope: scopes[0] } : {}),
        ...(after ? { after } : {}),
        ...(measures ? { measures: true as const } : {}),
        ...(covers ? { covers } : {}),
        ...(level ? { difficulty: { level, ...(reason ? { why: reason.why } : {}) } } : {}),
        ...notes,
      })
    }
  })
  for (const [index, raw] of lines.entries()) {
    const label = read.has(index) ? undefined : DETAIL.exec(raw)?.[1]
    if (label)
      problems.push(
        `Indent each ${label.replace(/ (?:easy|normal|hard)$/i, '')} line immediately under the slice it describes.`,
      )
  }
  return { slices, problems }
}

/**
 * The slices named after "after", from the parts that follow the type: null when there is none,
 * an empty list for "after none", and undefined when the parts are not that form.
 */
function parseAfter(parts: string[]): string[] | null | undefined {
  if (!parts.length) return null
  const [first = '', ...others] = parts
  const match = /^after\s+(\S.*)$/.exec(first)
  if (!match) return undefined
  const names = [match[1] ?? '', ...others].map((name) => name.trim())
  if (names.length === 1 && names[0] === 'none') return []
  return names.every((name) => /^\S+$/.test(name) && name !== 'none') ? names : undefined
}

/** The slugs a slice needs merged before it starts: what it names, or the one before it in its scope. */
export function needs(slices: readonly Slice[], index: number): string[] {
  const slice = slices[index]
  if (slice?.after) return slice.after
  const before = slices
    .slice(0, index)
    .filter(({ scope }) => scope === slice?.scope)
    .at(-1)
  return before ? [before.slug] : []
}

/**
 * Every reason the initiative cannot be approved yet; empty when it can. `taken` holds the slugs
 * already used by other work in this repository, so a slice never collides with a run.
 */
export function initiativeProblems(
  spec: Spec,
  taken: ReadonlySet<string>,
  revision?: { slug: string; dropped: ReadonlySet<string>; started: ReadonlySet<string> },
  scoped = false,
): { slices: Slice[]; problems: string[] } {
  const problems: string[] = []
  if (!spec.title) problems.push('The initiative needs a title (# Title).')
  else if (placeholderLine(spec.title))
    problems.push(placeholderProblem('Title', `# ${spec.title}`))
  const sliceText = spec.sections.get('Slices') ?? ''
  for (const name of ['Goal', 'Slices']) {
    const content = spec.sections.get(name)
    const line = placeholderLine(content ?? '')
    if (isEmpty(content)) problems.push(`${name} is empty.`)
    else if (line) problems.push(placeholderProblem(name, line))
  }
  const parsed = parseSlices(sliceText)
  const live = parsed.slices.filter((slice) => !revision?.dropped.has(slice.slug))
  const listed = live.length + parsed.problems.length
  if (!placeholderLine(sliceText)) problems.push(...parsed.problems)
  const minimum = revision && live[0] && revision.started.has(live[0].slug) ? 1 : MIN_SLICES
  if (listed === 0 && revision)
    problems.push(
      `Drop the initiative with wl drop ${revision.slug} "<reason>" if no slices remain.`,
    )
  // The size of each scope is limited instead.
  else if (!scoped && listed && (listed < minimum || listed > MAX_SLICES))
    problems.push(
      `There are ${listed} slices. An initiative has ${MIN_SLICES} to ${MAX_SLICES}: with one, plan it as a change; with more, split the initiative.`,
    )
  const seen = new Set<string>()
  for (const slice of parsed.slices) {
    if (seen.has(slice.slug)) problems.push(`The slug ${slice.slug} is listed twice.`)
    else if (taken.has(slice.slug))
      problems.push(`The slug ${slice.slug} is already used by other work here; choose another.`)
    // A slice can only wait for slices listed before it, so the order stays the reading order.
    for (const name of slice.after ?? [])
      if (!seen.has(name))
        problems.push(`${slice.slug} comes after ${name}, which is not a slice listed before it.`)
    seen.add(slice.slug)
  }
  if (
    !isEmpty(spec.sections.get('Open questions')) &&
    !placeholderLine(spec.sections.get('Open questions') ?? '')
  )
    problems.push('Open questions must be resolved and emptied before approval.')
  return { slices: parsed.slices, problems }
}

export interface SliceOf {
  initiative: string
  /** The scope it is in, when the initiative has them. */
  scope?: string
  position: number
  of: number
  delivers: string
}

/** Where a change sits in its initiative, from the initiative's approved slices. */
export function sliceOf(run: RunState, runs: readonly RunState[]): SliceOf | null {
  if (!run.partOf) return null
  const initiative = runs.find((candidate) => candidate.id === run.partOf?.run)
  const slices = initiative?.slices ?? []
  const index = slices.findIndex((slice) => slice.slug === (run.sliceSlug ?? run.slug))
  if (index < 0) return null
  return {
    initiative: run.partOf.slug,
    ...(slices[index]?.scope ? { scope: slices[index].scope } : {}),
    position: index + 1,
    of: slices.length,
    delivers: slices[index]?.delivers ?? '',
  }
}

/** A sentence naming the slice, ending with one full stop however the slice was written. */
export const sliceLine = (slice: SliceOf) =>
  `Slice ${slice.position} of ${slice.of} of ${slice.initiative}${slice.scope ? `, in ${slice.scope}` : ''}: ${slice.delivers.replace(/[.!?]*$/, '')}.`

/** Each scope of an initiative with its own run, in order. */
export function scopeRuns(initiative: RunState, runs: readonly RunState[]) {
  return (initiative.scopes ?? []).map((scope) => {
    // A scope that left the plan can come back later, with a run of its own.
    const own = runs.filter((run) => run.scopeOf?.run === initiative.id && run.slug === scope.slug)
    return { scope, run: own.find(({ phase }) => phase !== 'dropped') ?? own[0] ?? null }
  })
}

/** Whose plan a slice belongs to for its release: its scope, or its initiative without scopes. */
export function ownerOf(run: RunState, runs: readonly RunState[]): RunState | null {
  const initiative = runs.find(({ id }) => id === run.partOf?.run)
  if (!initiative) return null
  const scope = initiative.slices?.find(({ slug }) => slug === (run.sliceSlug ?? run.slug))?.scope
  return (
    scopeRuns(initiative, runs).find(({ scope: { slug } }) => slug === scope)?.run ?? initiative
  )
}

/**
 * Each slice of an initiative, or of one of its scopes, with the run that took it, if any, in order.
 * Dropping a scope leaves its unstarted slices out, so they have the run of the scope.
 */
export function sliceRuns(
  initiative: RunState,
  runs: readonly RunState[],
): { slice: Slice; run: RunState | null }[] {
  const whole = initiative.scopeOf?.run ?? initiative.id
  const left = new Map(
    [
      ...scopeRuns(initiative, runs),
      ...(initiative.scopeOf ? [{ scope: { slug: initiative.slug }, run: initiative }] : []),
    ].flatMap(({ scope, run }) => (run?.phase === 'dropped' ? [[scope.slug, run] as const] : [])),
  )
  const superseded = new Set(
    runs.flatMap((run) => {
      if (!run.requeuedFrom || run.partOf?.run !== whole) return []
      const earlier = runs.find((candidate) => candidate.id === run.requeuedFrom?.run)
      return earlier?.partOf?.run === whole &&
        (earlier.sliceSlug ?? earlier.slug) === (run.sliceSlug ?? run.slug)
        ? [earlier.id]
        : []
    }),
  )
  return (initiative.slices ?? []).map((slice) => ({
    slice,
    run:
      runs.find(
        (candidate) =>
          candidate.partOf?.run === whole &&
          (candidate.sliceSlug ?? candidate.slug) === slice.slug &&
          !superseded.has(candidate.id),
      ) ??
      left.get(slice.scope ?? '') ??
      null,
  }))
}

const settled = (run: RunState | null) => Boolean(run?.merge) || run?.phase === 'dropped'

/**
 * The slices that one still waits for: those it needs, and all of the scopes that its own comes
 * after. `done` says when a slice counts as delivered, which is its merge outside an integration.
 */
export function waitingFor(
  initiative: RunState,
  items: ReturnType<typeof sliceRuns>,
  index: number,
  done: (run: RunState) => boolean = (run) => Boolean(run.merge),
) {
  const slices = items.map(({ slice }) => slice)
  const needed = needs(slices, index)
  const earlier = initiative.scopes?.find(({ slug }) => slug === slices[index]?.scope)?.after ?? []
  return items.filter(
    ({ slice, run }) =>
      !(run && done(run)) &&
      (needed.includes(slice.slug) ||
        // A slice left out of an earlier scope no longer has anything to deliver.
        (earlier.includes(slice.scope ?? '') && run?.phase !== 'dropped')),
  )
}

/** Merged or dropped, slice by slice. The release starts here, for an initiative or for a scope. */
export const initiativeComplete = (initiative: RunState, runs: readonly RunState[]) =>
  initiative.kind === 'initiative' &&
  initiative.phase !== 'dropped' &&
  Boolean(initiative.slices?.length) &&
  sliceRuns(initiative, runs).every(({ run }) => settled(run))

/** What a scope still waits for, since the rest of its initiative has no say in it. */
export const missingSlices = (scope: RunState, runs: readonly RunState[]) =>
  `Missing: ${sliceRuns(scope, runs)
    .filter(({ run }) => !settled(run))
    .map(({ slice, run }) => `${slice.slug} (${run?.phase ?? 'not started'})`)
    .join(', ')}.`

/** Nothing left to do. With scopes, each one has its decision or was dropped. */
export const initiativeDone = (initiative: RunState, runs: readonly RunState[]) =>
  initiative.scopes
    ? initiative.phase !== 'dropped' &&
      scopeRuns(initiative, runs).every(
        ({ run }) => run?.phase === 'learned' || run?.phase === 'dropped',
      )
    : initiativeComplete(initiative, runs)

/** The merge that completes a flagged initiative or scope moves it into rollout, including parallel slices. */
export function lastRolloutSlice(run: RunState, runs: readonly RunState[]): RunState | null {
  if (!run.merge || !run.partOf) return null
  const parent = ownerOf(run, runs)
  if (!parent?.rollout || !initiativeComplete(parent, runs)) return null
  const last = sliceRuns(parent, runs)
    .map((slice) => slice.run)
    .filter((slice) => slice?.merge)
    .sort((a, b) => Date.parse(a?.merge?.at ?? '') - Date.parse(b?.merge?.at ?? ''))
    .at(-1)
  return last?.id === run.id ? parent : null
}

/**
 * A framed problem decided go whose plans are all finished (#259): each merged, a complete
 * initiative, or dropped, with at least one delivered. A dropped plan alone does not solve it.
 */
export function problemDone(problem: RunState, runs: readonly RunState[]): boolean {
  if (problem.kind !== 'problem' || problem.phase !== 'go') return false
  const plans = runs.filter((run) => run.from?.run === problem.id && !run.partOf)
  const delivered = (run: RunState) => Boolean(run.merge) || initiativeDone(run, runs)
  return plans.some(delivered) && plans.every((run) => delivered(run) || run.phase === 'dropped')
}

/** The command that plans a slice, as the skill runs it. */
export const sliceCommand = (initiative: string, slice: Slice) =>
  `wl plan start ${slice.slug} --type ${slice.type} --in ${initiative} "${slice.delivers.replace(/"/g, "'")}"`
