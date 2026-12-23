// Breaks the form of a command where a person would, so that it can be read in a narrow terminal.
// The words stay the same: the command reference joins the lines again.

export const WIDTH = 80

interface Piece {
  text: string
  /** Goes right after the piece before it, as the second half of a list of names. */
  glued?: boolean
}

/** The parts between spaces, where a quoted text or a <placeholder>, and any [group], is one part. */
function parts(text: string, groups: boolean): string[] {
  const found: string[] = []
  let part = ''
  let depth = 0
  let quote = ''
  for (const char of text) {
    if (quote) quote = char === quote ? '' : quote
    else if (char === '"' || char === "'") quote = char
    else if (char === '<' || (groups && char === '[')) depth += 1
    else if (char === '>' || (groups && char === ']')) depth -= 1
    if (char === ' ' && !depth && !quote) {
      found.push(part)
      part = ''
    } else part += char
  }
  return [...found, part].filter(Boolean)
}

function pieces(form: string, room: number): Piece[] {
  return parts(form, true).flatMap((option) => {
    if (option.length <= room) return [{ text: option }]
    const words = parts(option, false)
    // A group that is too long is read as its alternatives, each one from its bar.
    const alternatives: string[][] = []
    for (const word of words)
      if (word === '|' || !alternatives.length) alternatives.push([word])
      else alternatives.at(-1)?.push(word)
    return alternatives.flatMap((one) => {
      const text = one.join(' ')
      if (text.length <= room) return [{ text }]
      return one.flatMap((word) =>
        word.length <= room
          ? [{ text: word }]
          : word.split(/(?<=\|)/).map((name, index) => ({ text: name, glued: index > 0 })),
      )
    })
  })
}

/** The form in lines of at most `width`, each one after the first under what follows the command. */
export function wrapForm(form: string, width = WIDTH, margin = '  '): string[] {
  const command = /^(?:[a-z][a-z-]*(?: |$))+/.exec(form)?.[0] ?? ''
  const indent = ' '.repeat(margin.length + command.length)
  const lines: string[] = []
  let line = `${margin}${command}`
  let fresh = true
  for (const { text, glued } of pieces(form.slice(command.length), width - indent.length)) {
    const next = `${line}${fresh || glued ? '' : ' '}${text}`
    if (fresh || next.length <= width) line = next
    else {
      lines.push(line)
      line = `${indent}${text}`
    }
    fresh = false
  }
  return [...lines, line.trimEnd()]
}
