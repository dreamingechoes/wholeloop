// Plain-text helpers for what wl writes into git, where lines are read in terminals and many
// teams enforce a width.

/**
 * Wraps text at word boundaries. Paragraphs stay separated by one blank line, list items keep a
 * hanging indent, and a word longer than the width, such as a URL, stays whole on its own line.
 */
export function wrap(text: string, width = 72): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => {
      const lines = paragraph.split('\n')
      if (lines.every((line) => /^\s*[-*] /.test(line)))
        return lines.map((line) => fill(line.trim().slice(2), width, '- ', '  ')).join('\n')
      return fill(lines.join(' '), width, '', '')
    })
    .join('\n\n')
}

/**
 * The reverse of wrap, for text read in a browser rather than a terminal (#127): the lines of each
 * paragraph are joined, while paragraph breaks and list items stay. An agent used to commit bodies
 * may pass a paragraph already wrapped, and hard breaks render as a narrow column on GitHub.
 */
export function unwrap(text: string): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => {
      const lines = paragraph.split('\n').map((line) => line.trim())
      if (lines.every((line) => /^[-*] /.test(line))) return lines.join('\n')
      // A list item starts a new line; anything else continues the line before it.
      return lines.reduce(
        (joined, line, index) =>
          index === 0 ? line : /^[-*] /.test(line) ? `${joined}\n${line}` : `${joined} ${line}`,
        '',
      )
    })
    .join('\n\n')
}

function fill(text: string, width: number, first: string, rest: string): string {
  const lines: string[] = []
  let line = first
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const indent = lines.length ? rest : first
    if (line.length > indent.length && line.length + 1 + word.length > width) {
      lines.push(line)
      line = rest + word
    } else line += line.length > indent.length ? ` ${word}` : word
  }
  if (line.trim()) lines.push(line)
  return lines.join('\n')
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape sequences start with ESC.
export const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

/** Text from outside as one plain line: no colours, controls or characters that reorder it. */
export function oneLine(text: string, limit: number): string {
  const line = [
    ...text
      .replace(ANSI, '')
      .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\s]+/gu, ' ')
      .trim(),
  ]
  return line.length > limit ? `${line.slice(0, limit - 1).join('')}…` : line.join('')
}

/** One plain line whose spaces matter, such as a command that ran. It removes what oneLine removes. */
export function exactLine(text: string, limit: number): string {
  const line = [
    ...text
      .replace(ANSI, '')
      .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu, ' ')
      .trimEnd(),
  ]
  return line.length > limit ? `${line.slice(0, limit - 1).join('')}…` : line.join('')
}

/** Names in a sentence: a, b and c. */
export const andList = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** Quotes a line that wl did not write. A quote inside it cannot close the quotation. */
export const quotedLine = (text: string) => `"${text.replaceAll('"', "'")}"`

/** A value inside one cell of a Markdown table. */
export const cell = (text: string) => text.replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' ')

/** A recorded label cannot end its own code span or start another line of Markdown. */
export function codeLabel(label: string) {
  // Its spaces can be what the label is about.
  const text = exactLine(label, label.length)
  const ticks = '`'.repeat(
    Math.max(0, ...[...text.matchAll(/`+/g)].map((entry) => entry[0].length)) + 1,
  )
  return `${ticks} ${text} ${ticks}`
}
