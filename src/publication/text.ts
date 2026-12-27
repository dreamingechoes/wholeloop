// The text of a published plan, from the approved PRD alone. Pure, so the preview and the creation
// cannot differ. Notes, research and open questions never reach it. The rest of the plan does,
// because whoever takes an issue has only its text (#564).
import { needs } from '../plan/initiative.js'
import { acceptanceItems, slicePrd } from '../plan/prd.js'
import { type Measurement, readPrdFields } from '../plan/prd-fields.js'
import { isEmpty, parseSpec, type Spec, withoutComments } from '../plan/spec.js'
import { markdownHeadings } from '../shared/markdown-headings.js'
import type { Scope, Slice } from '../state/events.js'
import { ISSUE_SECTIONS } from '../templates/sections.js'

/** How the text names the issue of another slice, or null when that slice will never have one. */
export type Refer = (slice: string) => string | null

export interface PlanText {
  /** Absent for the milestone. */
  slice?: string
  title: string
  text(refer: Refer): string
}

const LONGEST_TITLE = 120

function titleOf(delivers: string): string {
  const title = delivers
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '')
  if (title.length <= LONGEST_TITLE) return title
  return `${title.slice(0, LONGEST_TITLE).replace(/\s+\S*$/, '')}…`
}

const section = (title: string, lines: readonly string[]) =>
  lines.length ? [`## ${title}\n${lines.join('\n')}`] : []
const measures = (metrics: readonly Measurement[]) =>
  metrics.map(
    ({ metric, kind, target, window }) => `- \`${metric}\` (${kind}): ${target}. Window: ${window}`,
  )

/** What the plan answers. One that does not apply says nothing to whoever takes the work. */
const answer = (text = '') => (isEmpty(text) || /^N\/A\b/i.test(text.trim()) ? '' : text.trim())
const part = (title: string, text: string | undefined) =>
  answer(text) ? [`## ${title}\n${answer(text)}`] : []

/**
 * What the milestone says: why the plan exists and when it is reached. The slices are not in it,
 * because each one is an issue.
 */
export function milestoneText({ title, sections }: Spec): PlanText {
  const text = [
    sections.get('Goal') ?? '',
    ...part('Problem', sections.get('Problem')),
    ...part('Who it is for', sections.get('Who it is for')),
    ...section(
      'Acceptance criteria',
      acceptanceItems(sections.get('Acceptance') ?? '').map((line) => `- ${line}`),
    ),
    ...section('Measures', measures(readPrdFields(sections).metrics)),
    ...part('Risks', sections.get('Risks')),
    ...part('Out of scope', sections.get('Out of scope')),
  ].join('\n\n')
  return { title: title.trim(), text: () => text }
}

const bullets = (text = '') =>
  text
    .split(/;\s+/)
    .filter((item) => answer(item))
    .map((item) => `- ${item.trim()}`)

const headingOf = (block: string) => /^## (.+)$/m.exec(block.split('\n')[0] ?? '')?.[1]
const same = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase()

/**
 * The blocks in the order of a team's template (#564). What the team adds stays with its own text for
 * whoever takes the issue, and a part that the template does not name goes after it, so the preview
 * never loses one. The last ones are the place in the plan and the lines that the factory reads.
 */
export function issueShape(
  template: string | null,
  blocks: readonly string[],
  known: readonly string[] = ISSUE_SECTIONS,
  /** How many blocks at the end are not sections. */
  last = 2,
): string[] {
  if (template === null) return [...blocks]
  const text = withoutComments(parseSpec(template).body)
  const headings = markdownHeadings(text).filter(({ level }) => level === 2)
  const named = headings.map(({ title }) => title)
  const own = blocks.slice(0, -last)
  return [
    text.slice(0, headings[0]?.start).trim(),
    ...headings.map(({ title, after }, index) => {
      const block = own.find((candidate) => same(headingOf(candidate) ?? '', title))
      const written = text.slice(after, headings[index + 1]?.start).trim()
      if (block) return written ? `${block}\n\n${written}` : block
      // A part of wl without content is left out, as it is without a template.
      if (!written && known.some((name) => same(name, title))) return ''
      return `## ${title}\n${written || 'Not in the plan.'}`
    }),
    ...own.filter((block) => !named.some((title) => same(headingOf(block) ?? '', title))),
    ...blocks.slice(-last),
  ].filter(Boolean)
}

/**
 * The text of one issue. It is a function of how the others are named, because their numbers exist
 * only after they are created.
 */
export function sliceText(
  spec: Spec,
  initiative: string,
  { slices, scopes = [] }: { slices: readonly Slice[]; scopes?: readonly Scope[] },
  index: number,
  template: string | null = null,
): PlanText {
  const slice = slices[index] as Slice
  const { problem, acceptance, metrics, flag, scope } = slicePrd(spec, slice)
  // The factory asks for written criteria. Without covered ones, what it delivers is the criterion.
  const criteria = acceptance.length ? acceptance.map(({ text }) => text) : [slice.delivers]
  const earlier = scopes.find(({ slug }) => slug === slice.scope)?.after ?? []
  return {
    slice: slice.slug,
    title: titleOf(slice.delivers),
    text: (refer) =>
      issueShape(template, [
        ...part('Problem', slice.why ?? problem),
        ...section('What this delivers', [slice.delivers]),
        ...section(
          'Acceptance criteria',
          criteria.map((line) => `- [ ] ${line}`),
        ),
        ...section('Out of scope', bullets(slice.leavesOut)),
        ...section('Good to know', [
          ...(slice.risk ? [`- **Risk:** ${slice.risk}`] : []),
          ...(flag ? [`- **Flag:** this adds \`${flag}\`.`] : []),
          ...(scope ? [`- **Scope:** \`${scope.slug}\`. ${scope.delivers}`] : []),
        ]),
        ...section('Measures', measures(metrics)),
        ...section('Waits for', [
          ...needs(slices, index)
            .flatMap((name) => refer(name) ?? [])
            .map((name) => `- ${name}`),
          ...earlier.map((name) => `- Every issue of the scope \`${name}\``),
        ]),
        `Part of **${spec.title.trim()}**, ${index + 1} of ${slices.length}.`,
        `Type: ${slice.type}\nInitiative: ${initiative}\nSlice: ${slice.slug}`,
      ]).join('\n\n'),
  }
}

const PLACES =
  /(?<![\w.~:/\\-])(?:~\/|\/(?:Users|home|root|private|tmp|var|Volumes|mnt|media)\/|[A-Za-z]:\\|file:\/\/\/?)[^\s`"'<>)\]|]*/g

/** Paths that only mean something on one computer. An address of the project is not one. */
export function localPaths(text: string, folders: readonly string[]): string[] {
  const own = folders.flatMap((folder) =>
    folder.length > 1
      ? text
          .split(/[\s`"'<>()[\]|]+/)
          .filter((word) => word === folder || word.startsWith(`${folder}/`))
      : [],
  )
  return [
    ...new Set([...(text.match(PLACES) ?? []), ...own].map((path) => path.replace(/[.,;:]+$/, ''))),
  ]
}
