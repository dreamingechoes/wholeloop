// Generated PR sections can be nested under the team's headings. Code samples are not sections.
interface Heading {
  title: string
  level: number
  start: number
  after: number
}

/**
 * The headings of a Markdown text with their place in it. What is in a code block or in a `details`
 * is not one.
 */
export function markdownHeadings(text: string): Heading[] {
  const headings: Heading[] = []
  let fence = ''
  let details = false
  let start = 0
  for (const line of text.split('\n')) {
    const after = start + line.length + 1
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && !details) {
      if (!fence) fence = mark
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = ''
    } else if (!fence) {
      if (/^\s*<details[\s>]/i.test(line)) details = true
      if (/^\s*<\/details>/i.test(line)) details = false
      const heading = details ? undefined : /^ {0,3}(#{1,6})[ \t]+(.+?)\s*#*\s*$/.exec(line)
      if (heading?.[1] && heading[2])
        headings.push({ title: heading[2], level: heading[1].length, start, after })
    }
    start = after
  }
  return headings
}

/**
 * The text under a heading, with its own subsections and without the heading. Undefined when there
 * is none, which is not the same as an empty one.
 */
export function markdownSection(text: string, title: string): string | undefined {
  const headings = markdownHeadings(text)
  const index = headings.findIndex((heading) => heading.title.toLowerCase() === title.toLowerCase())
  const heading = headings[index]
  if (!heading) return undefined
  const end = headings.slice(index + 1).find((candidate) => candidate.level <= heading.level)
  return text.slice(heading.after, end?.start).trim()
}
