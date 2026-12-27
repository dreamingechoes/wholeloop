// The part of an issue that wl wrote, between two hidden marks. The team writes around it, and the
// fingerprint in the last mark tells whether anybody edited the part itself. It is in the text, and
// not only in the store, so an issue whose creation was never recorded can still be compared. Only
// issues have marks: the list of milestones and other trackers would show them to the team.
import { createHash } from 'node:crypto'

const END = /<!-- \/wholeloop ([0-9a-f]{16}) -->/

/** A mark names the run too, because another person can plan work with the same name. */
const start = (run: string, slice: string) => `<!-- wholeloop ${run} ${slice} -->`

/** Ticking a criterion is progress and not an edit. Web editors also change the line ends. */
const normalized = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/^(\s*- )\[[xX]\]/gm, '$1[ ]')
    .trim()

/** What identifies a text. Spaces that a tracker changes by itself do not count. */
export const fingerprint = (title: string, text: string) =>
  createHash('sha256')
    .update(JSON.stringify([title.trim(), normalized(text)]))
    .digest('hex')
    .slice(0, 16)

/** The text between its marks. */
export const marked = (run: string, slice: string, title: string, text: string) =>
  `${start(run, slice)}\n${text}\n<!-- /wholeloop ${fingerprint(title, text)} -->`

interface Own {
  before: string
  text: string
  after: string
  fingerprint: string
}

/** The part that wl wrote for a slice. Null when its marks are not there. */
export function ownPart(body: string, run: string, slice: string): Own | null {
  const mark = start(run, slice)
  const from = body.indexOf(mark)
  if (from < 0) return null
  const rest = body.slice(from + mark.length)
  const end = END.exec(rest)
  if (!end?.[1]) return null
  return {
    before: body.slice(0, from),
    text: rest.slice(0, end.index).trim(),
    after: rest.slice(end.index + end[0].length),
    fingerprint: end[1],
  }
}

/** Whether somebody changed our part, which is then theirs and is not written over. */
export const isEdited = (title: string, own: Own) =>
  fingerprint(title, own.text) !== own.fingerprint

/**
 * A text with a new version of the part that wl wrote. What the team wrote outside of it and the
 * boxes that they ticked stay.
 */
export function replaced(own: Own, run: string, slice: string, title: string, text: string) {
  const ticked = new Set(
    own.text.split(/\r?\n/).flatMap((line) => /^\s*- \[[xX]\] (.*)$/.exec(line)?.[1]?.trim() ?? []),
  )
  const kept = text
    .split('\n')
    .map((line) => {
      const criterion = /^- \[ \] (.*)$/.exec(line)?.[1]
      return criterion && ticked.has(criterion.trim()) ? `- [x] ${criterion}` : line
    })
    .join('\n')
  return `${own.before}${marked(run, slice, title, kept)}${own.after}`
}
