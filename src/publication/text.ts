// The text of a published plan, from the approved PRD alone. Pure, so the preview and the creation
// cannot differ. Notes, research and open questions of the plan never reach it.
import { needs } from '../plan/initiative.js'
import { acceptanceItems, slicePrd } from '../plan/prd.js'
import { type Measurement, readPrdFields } from '../plan/prd-fields.js'
import type { Spec } from '../plan/spec.js'
import type { Scope, Slice } from '../state/events.js'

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

export function milestoneText({ title, sections }: Spec): PlanText {
  const text = [
    sections.get('Goal') ?? '',
    ...section(
      'Acceptance criteria',
      acceptanceItems(sections.get('Acceptance') ?? '').map((line) => `- ${line}`),
    ),
    ...section('Measures', measures(readPrdFields(sections).metrics)),
  ].join('\n\n')
  return { title: title.trim(), text: () => text }
}

export function sliceText(
  spec: Spec,
  initiative: string,
  { slices, scopes = [] }: { slices: readonly Slice[]; scopes?: readonly Scope[] },
  index: number,
): PlanText {
  const slice = slices[index] as Slice
  const { acceptance, metrics, flag, scope } = slicePrd(spec, slice)
  // The factory asks for written criteria. Without covered ones, what it delivers is the criterion.
  const criteria = acceptance.length ? acceptance.map(({ text }) => text) : [slice.delivers]
  const earlier = scopes.find(({ slug }) => slug === slice.scope)?.after ?? []
  return {
    slice: slice.slug,
    title: titleOf(slice.delivers),
    text: (refer) =>
      [
        slice.delivers,
        `Part of **${spec.title.trim()}**.`,
        ...section(
          'Acceptance criteria',
          criteria.map((line) => `- [ ] ${line}`),
        ),
        ...section('Measures', measures(metrics)),
        ...section('Flag', flag ? [`This slice adds \`${flag}\`.`] : []),
        ...section('Scope', scope ? [`\`${scope.slug}\`: ${scope.delivers}`] : []),
        ...section('Waits for', [
          ...needs(slices, index)
            .flatMap((name) => refer(name) ?? [])
            .map((name) => `- ${name}`),
          ...earlier.map((name) => `- Every issue of the scope \`${name}\``),
        ]),
        // The queue of the factory reads these three lines.
        `Type: ${slice.type}\nInitiative: ${initiative}\nSlice: ${slice.slug}`,
      ].join('\n\n'),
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
