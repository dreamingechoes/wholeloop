// The scopes of an initiative: parts that are released, measured and decided one by one, under the
// problem and the goal they share. Each is read as a smaller PRD, so whatever reads the plan of an
// initiative reads the plan of a scope in the same way.
import type { Scope, Slice } from '../state/events.js'
import { needs } from './initiative.js'
import { slugProblem } from './naming.js'
import {
  hasScopes,
  LAUNCH,
  MEASUREMENT,
  notApplicable,
  ROLLOUT,
  readPrdFields,
  SCOPES,
  tableCells,
} from './prd-fields.js'
import { parseSpec, placeholderLine, placeholderProblem, type Spec } from './spec.js'

export const MIN_SCOPES = 2
export const MAX_SCOPES = 4
/** Fewer slices than an initiative needs, because a part can be one change. */
const MAX_SCOPE_SLICES = 7

const SCOPE_LINE = /^-\s*\[[ xX]\]\s+(\S+?)(?:\s+\(after\s+([^)]+)\))?:\s*(\S.*)$/
const MEASURED = /^\s+Measured by:\s*(.*)$/i
const METRIC = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

type Sections = ReadonlyMap<string, string>
/** Without the flag, which its own part of Rollout says. */
type Listed = Omit<Scope, 'flag'>

const names = (text: string) => text.split(',').map((name) => name.trim())

function parseScopes(section: string): { scopes: Listed[]; problems: string[] } {
  const scopes: Listed[] = []
  const problems: string[] = []
  const lines = section.split('\n')
  let number = 0
  for (const [index, raw] of lines.entries()) {
    if (MEASURED.test(raw) && !SCOPE_LINE.test(lines[index - 1]?.trim() ?? ''))
      problems.push('Indent each Measured by line immediately under the scope it describes.')
    if (!raw.trim().startsWith('-')) continue
    number++
    const match = SCOPE_LINE.exec(raw.trim())
    if (!match) {
      problems.push(
        `Scope ${number} must read - [ ] <slug>: <what it delivers>, or - [ ] <slug> (after <scope>): <what it delivers>.`,
      )
      continue
    }
    const [, slug = '', after, delivers = ''] = match
    const bad = slugProblem(slug)
    if (bad) problems.push(`Scope ${number}: ${bad}`)
    const measured = MEASURED.exec(lines[index + 1] ?? '')?.[1]?.trim()
    const metrics = measured && !notApplicable(measured) ? names(measured) : []
    if (!measured || metrics.some((name) => !METRIC.test(name)))
      problems.push(
        `${slug} needs a line under it with the metrics that say whether it worked, such as Measured by: signup-rate, or Measured by: N/A — <reason>.`,
      )
    scopes.push({ slug, delivers, metrics, ...(after ? { after: names(after) } : {}) })
  }
  return { scopes, problems }
}

/** The part of a section under the heading of each scope, and the headings it has. */
function parts(section: string) {
  const blocks = section.split(/^###\s+`?(.+?)`?\s*$/m)
  const found = new Map<string, string>()
  for (let index = 1; index < blocks.length; index += 2)
    found.set(blocks[index] ?? '', (blocks[index + 1] ?? '').trim())
  return found
}

/** Its rows of the measurement table, with the header and everything written around the table. */
function rowsOf(section: string, metrics: readonly string[]) {
  const lines = section.split('\n')
  if (!metrics.length)
    return (
      lines.find((line) => /^Checkpoints:/i.test(line.trim())) ??
      'N/A — this scope has no metrics of its own.'
    )
  const rule = lines.findIndex((line) => /^\|?[\s:|-]*-{3}[\s:|-]*$/.test(line.trim()))
  return lines
    .filter(
      (line, index) =>
        index <= rule || !line.includes('|') || metrics.includes(tableCells(line)[0] ?? ''),
    )
    .join('\n')
}

/** The sections of the PRD as one scope sees them, which later steps read like any other plan. */
function sectionsOf(sections: Sections, scope: Listed): Map<string, string> {
  const own = new Map(sections)
  const launch = sections.get(LAUNCH) ?? ''
  const launches = parts(launch)
  own.delete(SCOPES)
  own.set('Goal', scope.delivers)
  own.set(MEASUREMENT, rowsOf(sections.get(MEASUREMENT) ?? '', scope.metrics))
  own.set(
    ROLLOUT,
    parts(sections.get(ROLLOUT) ?? '').get(scope.slug) ?? 'N/A — no flag was planned.',
  )
  own.set(
    LAUNCH,
    launches.size ? (launches.get(scope.slug) ?? 'N/A — no launch was planned.') : launch,
  )
  return own
}

export interface ScopePlan {
  scope: Scope
  sections: Map<string, string>
}

/** Each scope with its flag and the sections it owns. Empty for an initiative without scopes. */
export function scopePlans({ sections }: Spec): ScopePlan[] {
  if (!hasScopes(sections)) return []
  return parseScopes(sections.get(SCOPES) ?? '').scopes.map((listed) => {
    const own = sectionsOf(sections, listed)
    const flag = readPrdFields(own).rollout?.flag
    return { scope: { ...listed, ...(flag ? { flag } : {}) }, sections: own }
  })
}

/** The approved plan of a scope, as the PRD of an initiative. */
export function scopePrd({ scope, sections }: ScopePlan, spec: Spec): string {
  const kept = ['Problem', 'Goal', MEASUREMENT, ROLLOUT, LAUNCH]
  return [
    `---\nslug: ${scope.slug}\ntype: initiative\nstatus: approved\n---`,
    `# ${spec.title}: ${scope.delivers.replace(/[.!?]*$/, '')}`,
    ...kept.flatMap((name) => (sections.get(name) ? [`## ${name}\n${sections.get(name)}`] : [])),
    '',
  ].join('\n\n')
}

/** Every scope that has to be finished before this one starts, also through another. */
export function earlierScopes(scopes: readonly Pick<Scope, 'slug' | 'after'>[], slug: string) {
  const earlier = new Set<string>()
  const visit = (name: string) => {
    for (const before of scopes.find((scope) => scope.slug === name)?.after ?? [])
      if (!earlier.has(before)) {
        earlier.add(before)
        visit(before)
      }
  }
  visit(slug)
  return earlier
}

/**
 * Every reason the scopes cannot be approved yet. `dropped` holds the slices that no longer count,
 * and `taken` the slugs of other work here, because each scope is named in commands like any run.
 */
export function scopeProblems(
  spec: Spec,
  slices: readonly Slice[],
  { taken, dropped }: { taken: ReadonlySet<string>; dropped: ReadonlySet<string> },
): string[] {
  const { sections } = spec
  if (!hasScopes(sections))
    return slices.flatMap(({ slug, scope }) =>
      scope ? [`${slug} is in ${scope}, and the initiative has no ${SCOPES} section.`] : [],
    )
  const text = sections.get(SCOPES) ?? ''
  const placeholder = placeholderLine(text)
  if (placeholder) return [placeholderProblem(SCOPES, placeholder)]
  const { scopes, problems } = parseScopes(text)
  if (scopes.length < MIN_SCOPES || scopes.length > MAX_SCOPES)
    problems.push(
      `There ${scopes.length === 1 ? 'is 1 scope' : `are ${scopes.length} scopes`}. An initiative is split into ${MIN_SCOPES} to ${MAX_SCOPES}, or has no ${SCOPES} section.`,
    )
  const planned = readPrdFields(new Map([[MEASUREMENT, sections.get(MEASUREMENT) ?? '']])).metrics
  const kinds = new Map(planned.map(({ metric, kind }) => [metric, kind]))
  const listed = new Set(scopes.map(({ slug }) => slug))
  const plans = scopePlans(spec)
  const flags = new Map<string, string>()
  const seen = new Set<string>()

  for (const { slug, after, metrics } of scopes) {
    if (seen.has(slug)) problems.push(`The scope ${slug} is listed twice.`)
    else if (taken.has(slug))
      problems.push(`The slug ${slug} is already used by other work here; choose another.`)
    if (slices.some((slice) => slice.slug === slug))
      problems.push(`${slug} names both a scope and a slice; choose another slug for one of them.`)
    for (const name of after ?? [])
      if (!seen.has(name))
        problems.push(`${slug} comes after ${name}, which is not a scope listed before it.`)
    seen.add(slug)
    const own = slices.filter((slice) => slice.scope === slug && !dropped.has(slice.slug)).length
    const left = slices.some((slice) => slice.scope === slug)
    if (!left) problems.push(`${slug} has no slices. Name it with "in ${slug}" in at least one.`)
    if (own > MAX_SCOPE_SLICES)
      problems.push(`${slug} has ${own} slices. A scope has ${MAX_SCOPE_SLICES} at most.`)
    for (const metric of metrics)
      if (!kinds.has(metric))
        problems.push(`${slug} is measured by ${metric}, which is not in the ${MEASUREMENT}.`)
  }
  for (const [metric, kind] of kinds) {
    const owners = scopes.filter(({ metrics }) => metrics.includes(metric)).map(({ slug }) => slug)
    if (!owners.length)
      problems.push(`Metric ${metric} belongs to no scope. Add it to a Measured by line.`)
    else if (owners.length > 1 && kind === 'adoption')
      problems.push(
        `Metric ${metric} is in ${owners.join(' and ')}. Only a guardrail can belong to several scopes.`,
      )
  }
  for (const [name, required] of [
    [ROLLOUT, true],
    [LAUNCH, false],
  ] as const) {
    const section = sections.get(name) ?? ''
    if (!section || notApplicable(section) || placeholderLine(section)) continue
    const headings = parts(section)
    // A launch without headings is the same for every scope.
    if (!required && !headings.size) {
      problems.push(...readPrdFields(new Map([[name, section]])).problems)
      continue
    }
    for (const heading of headings.keys())
      if (!listed.has(heading))
        problems.push(`${name} has a part for ${heading}, which is not a scope.`)
    for (const { scope, sections: own } of plans) {
      if (!headings.has(scope.slug)) {
        if (required)
          problems.push(
            `${name} needs a ### ${scope.slug} heading with its flag and steps, or N/A — <reason>.`,
          )
        continue
      }
      if (!headings.get(scope.slug)) problems.push(`${name} is empty under ${scope.slug}.`)
      else
        problems.push(
          ...readPrdFields(new Map([[name, own.get(name) ?? '']])).problems.map(
            (problem) => `${scope.slug}: ${problem}`,
          ),
        )
    }
  }
  for (const { scope } of plans) {
    if (!scope.flag) continue
    const other = flags.get(scope.flag)
    if (other)
      problems.push(`${other} and ${scope.slug} share ${scope.flag}. Each scope has its own flag.`)
    else flags.set(scope.flag, scope.slug)
  }
  for (const [index, { slug, scope: name, covers }] of slices.entries()) {
    const plan = plans.find(({ scope }) => scope.slug === name)
    if (!name) {
      problems.push(`${slug} is in no scope. Name one with "in <scope>" after its type.`)
      continue
    }
    if (!plan) {
      problems.push(`${slug} is in ${name}, which is not listed under ${SCOPES}.`)
      continue
    }
    for (const metric of covers?.metrics ?? [])
      if (kinds.has(metric) && !plan.scope.metrics.includes(metric))
        problems.push(`${slug} instruments ${metric}, which does not belong to ${name}.`)
    if (covers?.flag && plan.scope.flag !== `flag.${covers.flag}`)
      problems.push(`${slug} adds flag ${covers.flag}, which is not the flag of ${name}.`)
    const earlier = earlierScopes(scopes, name)
    for (const dependency of needs(slices, index)) {
      const other = slices.find((slice) => slice.slug === dependency)?.scope
      if (other && other !== name && !earlier.has(other))
        problems.push(
          `${slug} waits for ${dependency}, which is in ${other}. Add (after ${other}) to ${name}, or move one of them.`,
        )
    }
  }
  return problems
}
