// An approved initiative is the source a slice reads for only the acceptance, metrics and flag it owns.
import type { Slice } from '../state/events.js'
import {
  baselineProvenance,
  hasScopes,
  LAUNCH,
  LAUNCH_COLUMNS,
  MEASUREMENT,
  MEASUREMENT_COLUMNS,
  notApplicable,
  ROLLOUT,
  ROLLOUT_COLUMNS,
  readPrdFields,
  SCOPES,
  table,
} from './prd-fields.js'
import { scopePlans } from './scopes.js'
import {
  parseSpec,
  placeholderLine,
  placeholderProblem,
  type Spec,
  sectionsOf,
  withoutComments,
} from './spec.js'

const PRD_SECTIONS = [
  'Problem',
  'Hypothesis',
  'Who it is for',
  'Goal',
  'Acceptance',
  MEASUREMENT,
  ROLLOUT,
  LAUNCH,
  'Risks',
  'Out of scope',
  'Slices',
] as const
const REQUIRED = new Set<string>(['Problem', 'Goal', 'Acceptance', 'Slices'])

/** Old initiatives can still be revised or start slices. The seed distinguishes new plans. */
export const PRD_DRAFT_HASH = 'prd-draft-hash'

/**
 * Whether an initiative has more than its goal and its slices, so that it is checked as a PRD. The
 * first ones that were approved do not.
 */
export const hasPrd = (spec: Spec) =>
  PRD_SECTIONS.some(
    (section) =>
      section !== 'Goal' &&
      section !== 'Slices' &&
      section !== 'Out of scope' &&
      spec.sections.has(section),
  )

type Frame = { problem: string; successMeasure: string } | null
type Brief = { answer: string } | null

function sectionDrafts(
  idea: string,
  frame: Frame,
  brief: Brief,
): Record<(typeof PRD_SECTIONS)[number], string> {
  return {
    Problem: frame?.problem || brief?.answer || '<Describe the problem and its evidence.>',
    Hypothesis: frame
      ? `${idea || '<Describe what will change.>'}\n\nExpected result: ${frame.successMeasure}`
      : '<State what you expect to change and why.>',
    'Who it is for': '<Name the people affected and who owns the decision.>',
    Goal: idea || '<Describe the outcome for the whole initiative.>',
    Acceptance: '- [ ] <An observable result for the whole initiative.>',
    [MEASUREMENT]: table(MEASUREMENT_COLUMNS, [
      [
        frame ? 'success' : '<metric>',
        'adoption',
        frame ? 'unverified — no baseline was recorded in the frame' : '<value and provenance>',
        frame?.successMeasure || '<target>',
        frame ? 'metric.success' : 'metric.<name>',
        '<window>',
        '<closing rule>',
      ],
    ]),
    [ROLLOUT]: `Flag: flag.<name>\n\n${table(ROLLOUT_COLUMNS, [['<percent>%', '<entry criteria>', '<exit criteria>', '<rollback rule>']])}`,
    [LAUNCH]: table(LAUNCH_COLUMNS, [['<audience>', '<channel>']]),
    Risks: '<Name the risks and how they will be handled.>',
    'Out of scope': '<Describe what stays out of this initiative.>',
    Slices: '- [ ] <slice-slug> (<type>): <What this slice delivers.>',
  }
}

/** The names of the built-in sections, or the sections themselves as an empty PRD has them. */
export function prdSections(template: string | null, written = false): string[] {
  if (written) {
    const drafts = sectionDrafts('', null, null)
    return PRD_SECTIONS.map((name) => `## ${name}\n${drafts[name]}`)
  }
  if (template === null) return [...PRD_SECTIONS]
  // A template can leave out what wl does not need, and then nothing asks for it.
  const named = parseSpec(template).sections
  return PRD_SECTIONS.filter((name) => named.has(name))
}

const COMMENT = /<!--[\s\S]*?-->/g

/** A template's sections in its own order: its guidance, then what is known or its own text. */
function templateDrafts(
  template: string,
  drafts: Record<string, string>,
  known: ReadonlySet<string>,
): Map<string, string> {
  const { body, sections } = parseSpec(template)
  const guidance = sectionsOf(withoutComments(body), body)
  return new Map(
    [...sections].map(([name, own]) => {
      const text = known.has(name) ? drafts[name] : own || drafts[name]
      // The person's own code blocks are content, so a comment inside one is not guidance.
      const comments = (guidance.get(name) ?? '').replace(/^(`{3,}|~{3,})[\s\S]*?^\1/gm, '')
      return [name, [...(comments.match(COMMENT) ?? []), text].filter(Boolean).join('\n')]
    }),
  )
}

/**
 * The first text of a PRD, from the idea and from what an imported document, a framed problem or a
 * brief already say. The words of an imported section win. One that a PRD does not have stays only
 * when the project has a template.
 */
export function prdDraft(
  slug: string,
  idea: string,
  imported: string | null,
  frame: Frame,
  brief: Brief,
  template: string | null = null,
) {
  const source = imported === null ? null : parseSpec(imported.replace(/\r\n/g, '\n'))
  const title = source?.title || idea || slug.replaceAll('-', ' ')
  const drafts = sectionDrafts(idea, frame, brief)
  const supplied = new Map(
    [...(source?.sections ?? [])].map(([name, text]) => [name.toLowerCase(), text]),
  )
  // Scopes are kept from a document that has them, and not offered to one that does not.
  const headings = new Map<string, string>(
    [...PRD_SECTIONS, SCOPES].map((name) => [name.toLowerCase(), name]),
  )
  const missing = PRD_SECTIONS.filter((name) => !supplied.get(name.toLowerCase()))
  if (template !== null) {
    const known = new Set([
      ...(idea ? ['Goal'] : []),
      ...(frame || brief ? ['Problem'] : []),
      ...(frame ? ['Hypothesis', MEASUREMENT] : []),
    ])
    const shape = templateDrafts(template, drafts, known)
    const names = new Map([...shape.keys()].map((name) => [name.toLowerCase(), name]))
    // The document's own sections are kept whole, including those the template does not name.
    const extra = [...(source?.sections ?? [])].filter(
      ([name, text]) => text && !names.has(name.toLowerCase()),
    )
    const lacking = [...shape.keys()].filter((name) => !supplied.get(name.toLowerCase()))
    return document(
      [
        ...[...shape].map(([name, text]) => [name, supplied.get(name.toLowerCase()) || text]),
        ...extra.map(([name, text]) => [headings.get(name.toLowerCase()) ?? name, text]),
      ].map(([name, text]) => `## ${name}\n${text}`),
      lacking,
    )
  }
  return document(
    [
      ...[...supplied].flatMap(([key, text]) => {
        const name = headings.get(key)
        return name && text ? [`## ${name}\n${text}`] : []
      }),
      ...missing.map((name) => `## ${name}\n${drafts[name]}`),
    ],
    missing,
  )

  function document(sections: string[], missing: string[]) {
    return {
      text: [
        `---\nslug: ${slug}\ntype: initiative\nstatus: draft\n---`,
        `# ${title.replace(/\s+/g, ' ')}`,
        ...sections,
        '',
      ].join('\n\n'),
      ...(imported === null ? {} : { missing }),
    }
  }
}

/**
 * The items of a list, with bullets, boxes or numbers. A slice names them by their position here,
 * so the order counts.
 */
export function acceptanceItems(section: string) {
  return section.split('\n').flatMap((line) => {
    const item = /^\s*(?:[-*]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)(\S.*?)\s*$/.exec(line)?.[1]
    return item ? [item] : []
  })
}

/**
 * Why a PRD cannot be approved, without the problems of its goal and its slices, which the
 * initiative finds itself.
 */
export function prdProblems(
  spec: Spec,
  slices: readonly Slice[],
  template: string | null = null,
): string[] {
  // The initiative validator already covers Goal and Slices, including earlier revisions.
  const problems: string[] = []
  const readable = new Map(spec.sections)
  const asked = new Set([...REQUIRED, ...prdSections(template)])
  for (const section of PRD_SECTIONS) {
    if (!asked.has(section) && !readable.has(section)) continue
    const text = readable.get(section) ?? ''
    if (section === 'Goal' || section === 'Slices') {
      if (notApplicable(text)) problems.push(`${section} is required.`)
      continue
    }
    const placeholder = placeholderLine(text)
    if (!text || /^N\/A\s*$/i.test(text)) problems.push(`${section} is empty.`)
    else if (notApplicable(text) && REQUIRED.has(section)) problems.push(`${section} is required.`)
    else if (placeholder) {
      problems.push(placeholderProblem(section, placeholder))
      readable.delete(section)
    }
  }
  const { metrics, rollout, problems: fields } = readPrdFields(readable)
  problems.push(...fields)
  const criteria = acceptanceItems(readable.get('Acceptance') ?? '')
  if (
    readable.get('Acceptance') &&
    !criteria.length &&
    !notApplicable(readable.get('Acceptance') ?? '')
  )
    problems.push(
      'Acceptance needs a list of observable results so slices can refer to each one by number.',
    )
  for (const metric of metrics)
    if (
      baselineProvenance(metric.baseline) === 'not instrumented' &&
      !slices.some((slice) => slice.covers?.metrics.includes(metric.metric))
    )
      problems.push(
        `Metric ${metric.metric} is not instrumented. Name the slice that instruments it.`,
      )
  for (const { slug, covers } of slices) {
    if (!covers) continue
    for (const index of covers.acceptance)
      if (index > criteria.length)
        problems.push(`${slug} covers acceptance ${index}, which is not listed.`)
    for (const metric of covers.metrics)
      if (!metrics.some((entry) => entry.metric === metric))
        problems.push(`${slug} instruments ${metric}, which is not in the Measurement plan.`)
    if (!hasScopes(readable) && covers.flag && rollout?.flag !== `flag.${covers.flag}`)
      problems.push(`${slug} adds flag ${covers.flag}, which is not the Rollout flag.`)
  }
  return problems
}

/** The part of the PRD that a slice is responsible for, and nothing of the others. */
export function slicePrd(spec: Spec, slice: Slice) {
  const { sections } = spec
  const plan = scopePlans(spec).find(({ scope }) => scope.slug === slice.scope)
  const { metrics, rollout } = readPrdFields(plan?.sections ?? sections)
  const criteria = acceptanceItems(sections.get('Acceptance') ?? '')
  return {
    problem: sections.get('Problem') ?? '',
    goal: sections.get('Goal') ?? '',
    ...(slice.why ? { why: slice.why } : {}),
    ...(slice.leavesOut ? { leavesOut: slice.leavesOut } : {}),
    ...(slice.risk ? { risk: slice.risk } : {}),
    ...(plan ? { scope: { slug: plan.scope.slug, delivers: plan.scope.delivers } } : {}),
    acceptance: (slice.covers?.acceptance ?? []).flatMap((number) =>
      criteria[number - 1] ? [{ number, text: criteria[number - 1] ?? '' }] : [],
    ),
    metrics: metrics.filter(({ metric }) => slice.covers?.metrics.includes(metric)),
    ...(rollout && `flag.${slice.covers?.flag}` === rollout.flag ? { flag: rollout.flag } : {}),
  }
}

/** That part as the lines that whoever writes the spec of the slice reads. */
export function slicePrdLines(prd: ReturnType<typeof slicePrd>) {
  return [
    `PRD Problem: ${prd.problem}`,
    `PRD Goal: ${prd.goal}`,
    ...(prd.why ? [`Slice why: ${prd.why}`] : []),
    ...(prd.leavesOut ? [`Slice leaves out: ${prd.leavesOut}`] : []),
    ...(prd.risk ? [`Slice risk: ${prd.risk}`] : []),
    ...(prd.scope ? [`Scope ${prd.scope.slug}: ${prd.scope.delivers}`] : []),
    ...prd.acceptance.map(({ number, text }) => `Acceptance ${number}: ${text}`),
    ...prd.metrics.map(
      (metric) =>
        `Instruments ${metric.metric}: ${metric.kind}, target ${metric.target}, baseline ${metric.baseline}, source ${metric.source}, window ${metric.window}, closes when ${metric.closingRule}.`,
    ),
    ...(prd.flag ? [`Adds flag: ${prd.flag}`] : []),
  ]
}
