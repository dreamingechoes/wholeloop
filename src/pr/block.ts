// What wl knows of a branch that it did not build (#592), kept in one part of the description. An
// update replaces this part and nothing else, so what a person wrote around it always stays.
import { NO_CRITERIA } from '../outcome/document.js'
import { markdownHeadings } from '../shared/markdown-headings.js'
import { fillTemplate, nest } from './template.js'

const HEADING = 'wholeloop'
const END = '<!-- end of wholeloop -->'
const MOST_COMMITS = 50
/** Takes the place that a template has for its checks, because the results change with each commit. */
const POINTER = 'Listed at the end of this description, with the commit that they ran on.'

interface BranchFacts {
  commit: string
  commits: readonly string[]
  checks: readonly { name: string; passed: boolean }[]
  review?: { findings: number }
  closes?: string
}

const short = (commit: string) => commit.slice(0, 7)

/** The part of the description that `wl` owns in the pull request of such a branch. */
export function branchBlock({ commit, commits, checks, review, closes }: BranchFacts): string {
  const shown = commits.slice(0, MOST_COMMITS)
  return [
    `## ${HEADING}`,
    ...(closes ? [closes] : []),
    NO_CRITERIA.replace('wl', '`wl`'),
    '### Commits',
    [
      ...shown.map((line) => `- ${line}`),
      ...(commits.length > shown.length ? [`- And ${commits.length - shown.length} more.`] : []),
    ].join('\n'),
    '### Checks',
    `They ran on \`${short(commit)}\`, in a folder of their own without uncommitted changes.`,
    [
      '| Check | Result |',
      '| --- | --- |',
      ...checks.map(({ name, passed }) => `| ${name} | ${passed ? 'passed' : 'failed'} |`),
    ].join('\n'),
    ...(review
      ? [
          '### Review',
          `\`wl\` reviewed \`${short(commit)}\` and recorded ${review.findings === 1 ? '1 finding' : `${review.findings} findings`}.`,
        ]
      : []),
    END,
  ].join('\n\n')
}

/** Everything of a description that is not the part of wl. */
function around(body: string): [before: string, after: string] {
  const text = body.replaceAll('\r\n', '\n')
  const headings = markdownHeadings(text)
  const index = headings.findIndex(({ title, level }) => level === 2 && title === HEADING)
  const start = headings[index]?.start
  if (start === undefined) return [text.trim(), '']
  const end = text.indexOf(END, start)
  // Somebody can remove the closing mark. The next heading of the same level ends the part then.
  const next = headings.slice(index + 1).find(({ level }) => level <= 2)?.start
  const after = end < 0 ? next : end + END.length
  return [text.slice(0, start).trim(), after === undefined ? '' : text.slice(after).trim()]
}

/**
 * The description of a pull request without the part that `wl` owns, which is what people wrote.
 */
export const outsideBlock = (body: string) => around(body).join('\n')

/** The description with that part changed and the rest as it was. */
export const withBlock = (body: string, block: string) => {
  const [before, after] = around(body)
  return `${[before, block, after].filter(Boolean).join('\n\n')}\n`
}

/** The summary of the person, in the template of the repository when it has one. */
export function branchBody(summary: string, template: string | null, block: string): string {
  if (template === null) return withBlock(summary, block)
  const filled = fillTemplate(template, `${summary}\n\n## Checks\n${POINTER}\n`)
  const own = markdownHeadings(filled)
    .filter(({ title, level }) => level === 2 && title === HEADING)
    .at(-1)
  if (!own) return withBlock(filled, block)
  // What found no place in the template goes before the part of wl, or an update would remove it.
  const rest = filled.slice(own.after).replace(`### Checks\n${nest(POINTER, 1)}`, '')
  return withBlock(`${filled.slice(0, own.start).trim()}\n\n${nest(rest.trim(), -1)}`, block)
}
