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
