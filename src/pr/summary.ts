// What a reviewer reads first (#562). The message of a commit is plain text, so the build writes this
// one apart, with marks and lists. Only the shape is checked: whether it is true is for the reviewer.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { GENERATED } from '../build/attribution.js'
import { markdownHeadings } from '../shared/markdown-headings.js'
import { linkedSpec, specPath } from '../workspace/paths.js'

export const SUMMARY = 'summary.md'
export const WHAT = 'What changes'
export const TRY = 'How to try it'
export const REJECTED = 'Alternatives rejected'
const SECTIONS = [WHAT, TRY, REJECTED]
/** Two or three sentences. A longer start is the wall of text that this file exists to avoid. */
const LEAD_LIMIT = 500

export const SUMMARY_TEMPLATE = `<!-- One to three short sentences: what was wrong or missing, and for whom. -->

## ${WHAT}
<!-- One bullet for each change that somebody notices. Put names of code in backticks and the
important words in bold. -->

## ${TRY}
<!-- Numbered steps for the reviewer, from starting the project to what they should see. When nobody
can try it by hand, say so and name the command that proves it. -->

## ${REJECTED}
<!-- One bullet for each: what it was, in bold, and why it lost. Remove this section without any. -->
`

interface Summary {
  lead: string
  sections: { title: string; text: string }[]
}

/** Next to the spec, seen from the checkout of the build. */
export const summaryPath = (root: string, work: string, slug: string) =>
  join(dirname(work === root ? specPath(root, slug) : linkedSpec(work, slug)), SUMMARY)

/** Leaves the headings ready, and never touches a file that is there. */
export function openSummary(file: string): void {
  if (existsSync(file)) return
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, SUMMARY_TEMPLATE)
}

const known = (title: string) =>
  SECTIONS.find((section) => section.toLowerCase() === title.trim().toLowerCase())

/** The summary in its parts, without the lines that tools add to sign their work. */
export function parseSummary(written: string): Summary {
  const text = written
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .filter((line) => !GENERATED.test(line) && !/^\s*co-authored-by:/i.test(line))
    .join('\n')
  const headings = markdownHeadings(text)
  return {
    lead: text.slice(0, headings[0]?.start).trim(),
    sections: headings.map(({ title, after }, index) => ({
      title: known(title) ?? title,
      text: text.slice(after, headings[index + 1]?.start).trim(),
    })),
  }
}

/** What keeps it from the pull request, each with what to do about it. */
export function summaryProblems(written: string): string[] {
  const { lead, sections } = parseSummary(written)
  const has = (title: string) => sections.some((section) => section.title === title && section.text)
  const others = sections.filter(({ title }) => !known(title)).map(({ title }) => title)
  const prose = written.replace(/<!--[\s\S]*?-->|```[\s\S]*?```|`[^`\n]*`/g, '')
  return [
    ...(lead ? [] : ['it does not begin with what was wrong or missing']),
    ...(lead.length > LEAD_LIMIT
      ? [
          `its first paragraph has ${lead.length} characters and the limit is ${LEAD_LIMIT}: move the detail to the sections`,
        ]
      : []),
    ...[WHAT, TRY].filter((title) => !has(title)).map((title) => `"## ${title}" is empty`),
    ...(has(WHAT) && !/^\s*[-*] /m.test(sections.find(({ title }) => title === WHAT)?.text ?? '')
      ? [`"## ${WHAT}" is not a list`]
      : []),
    // wl writes the other sections from its records, and a second one could say something else.
    ...(others.length ? [`wl does not know the heading ${others.join(', ')}: remove it`] : []),
    ...(new Set(sections.map(({ title }) => title)).size < sections.length
      ? ['a heading is there twice']
      : []),
    ...(/<\/?(?:details|summary)\b/i.test(prose)
      ? ['it folds text with HTML: remove the tags']
      : []),
  ]
}

/** The text of a file that can open a pull request, or why it cannot. */
export function readSummary(file: string): { text: string } | { problems: string[] } {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const problems = text ? summaryProblems(text) : ['it is not there']
  return problems.length ? { problems } : { text }
}

/** What the build is asked to write for the reviewer. */
export const summaryPrompt = (file: string) =>
  `Before the commit, write ${file} for the person who reviews the pull request. Keep its headings. Begin with what was wrong in one to three short sentences, then use short lists, with code in backticks and the important words in bold. Under "${TRY}" give steps that a person can follow by hand, and only commands that the repository has. It is the only file to write at that point, and it needs no new check.`
