// What a page promises: that a step has its parts, that an example is what wl prints, that a message is one
// of wl and that a diagram can be read. Each of them was true on the day that somebody wrote it (#716).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

const STEP = [
  'Why this step exists',
  'Do it',
  'What it leaves',
  'Situations that you will meet',
  'From a terminal',
  'Make it yours',
  'Questions',
]
const GUIDE = ['When you want it', 'Situations that you will meet', 'Questions']
/** How a page begins, so that a reader knows in a moment whether it is the right one. */
const IN_SHORT = '> **In short.**'
/** Where a step says how it is called. The three names are different, and a reader knows only one. */
const CLIENTS = '| Claude Code | Codex | OpenCode |'
/** More boxes than this are two ideas. */
const BOXES = 12
const GAP = '…'

const read = (root, path) => readFileSync(join(root, path), 'utf8')
const pagesIn = (root, folder) =>
  readdirSync(join(root, folder))
    .filter((file) => file.endsWith('.md'))
    .sort()
    .map((file) => posix.join(folder, file))
const withMessages = (root) => [...pagesIn(root, 'docs/steps'), ...pagesIn(root, 'docs/guides')]
const withExamples = (root) => [
  ...withMessages(root),
  ...['docs/stories', 'docs/reference/commands'].flatMap((folder) =>
    existsSync(join(root, folder)) ? pagesIn(root, folder) : [],
  ),
]
/** The text of one part. What a command prints can have headings too, and they end nothing. */
const partOf = (text, title) => {
  const kept = text.replace(/^```[\s\S]*?^```$/gm, (block) => block.replaceAll('\n#', '\n #'))
  return kept.split(`\n## ${title}\n`)[1]?.split('\n## ')[0] ?? ''
}
const oneSpace = (text) => text.replace(/\s+/g, ' ').trim()

/** The blocks of code of one language, each with its lines. */
const blocksOf = (text, language) =>
  [...text.matchAll(new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\`$`, 'gm'))].map(
    ([, body]) => body,
  )

function missingParts(root, path, parts, start) {
  const text = read(root, path)
  const titles = [...text.matchAll(/^## (.+)$/gm)].map(([, title]) => title)
  const problems = parts
    .filter((part) => !titles.includes(part))
    .map((part) => `${path} has no part “${part}”.`)
  const own = titles.filter((title) => parts.includes(title))
  if (!problems.length && own.join() !== parts.join())
    problems.push(`${path} has its parts in another order: ${parts.join(', ')}.`)
  if (!text.replace(/^# .+\n\n/m, '\0').includes(`\0${start} `))
    problems.push(`${path} does not begin with what the reader gets, as in “${start} …”.`)
  return problems
}

/** The parts that a page of each kind has, so that a reader finds the same thing in the same place. */
export function partProblems(root) {
  const steps = pagesIn(root, 'docs/steps').flatMap((path) => {
    const how = partOf(read(root, path), 'Do it')
    return [
      ...missingParts(root, path, STEP, IN_SHORT),
      ...(how.includes(CLIENTS) ? [] : [`${path} does not say how to call it in each client.`]),
    ]
  })
  return [
    ...steps,
    ...['docs/guides', 'docs/extending'].flatMap((folder) =>
      pagesIn(root, folder).flatMap((path) => missingParts(root, path, GUIDE, IN_SHORT)),
    ),
  ]
}

/** The commands that the steps and the guides show with what they print. */
export function shownExamples(root) {
  return withExamples(root).flatMap((path) =>
    blocksOf(read(root, path), 'text').flatMap((block) =>
      block
        .split(/^\$ /m)
        .slice(1)
        .map((part) => {
          const [command = '', ...output] = part.split('\n')
          return { path, command: command.trim(), output: output.join('\n') }
        }),
    ),
  )
}

/** The examples that show something else than what the command printed. A gap is written as “…”. */
export function exampleProblems(root, recorded, byHand = {}, inStories = recorded) {
  return shownExamples(root).flatMap(({ path, command, output }) => {
    if (Object.hasOwn(byHand, command)) return []
    // A story has a project of its own, so the same command can say something else there.
    const printed = (path.startsWith('docs/stories/') ? inStories : recorded)[command]
    if (printed === undefined) return [`${path}: nobody ran ${command}.`]
    let rest = oneSpace(printed)
    for (const piece of output.split(GAP).map(oneSpace).filter(Boolean)) {
      const place = rest.indexOf(piece)
      if (place < 0) return [`${path}: ${command} does not print “${piece.slice(0, 80)}”.`]
      rest = rest.slice(place + piece.length)
    }
    return []
  })
}

/** The messages of “Questions” that wl does not have. A part that changes is written as “…”. */
export function messageProblems(root, code) {
  const known = oneSpace(code).replaceAll("\\'", "'")
  return withMessages(root).flatMap((path) => {
    const text = read(root, path)
    const part = partOf(text, 'Questions')
    const messages = [...part.matchAll(/^\| `([^`]+)` \|/gm)].map(([, message]) => message)
    if (!messages.length) return [`${path} names no message of wl.`]
    return messages
      .filter((message) => {
        const pieces = message.split(GAP).map((piece) => piece.trim())
        return !pieces.some(Boolean) || !pieces.every((piece) => known.includes(piece))
      })
      .map((message) => `${path}: wl has no message “${message}”.`)
  })
}

/** The code of wl as one text, to look for a message in it. */
export const codeOf = (root) =>
  readdirSync(join(root, 'src'), { recursive: true })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => read(root, join('src', file)))
    .join('\n')

/** The lines to copy that end with a comment. Where the shell has none, its words go to the command. */
export function commentProblems(root, paths) {
  return paths.flatMap((path) =>
    blocksOf(read(root, path), 'sh')
      .flatMap((block) => block.split('\n'))
      .filter((line) => /^\s*[^#\s].*\s#\s/.test(line))
      .map((line) => `${path} has a comment after a command: ${line.trim()}`),
  )
}

const NODE = /\b([a-z]\w*)(\(\[|\[\(|\{\{|\(|\[|\{|>)/g
const SHAPES = ['(', '[', '{{', '[(']

/** The diagrams that have too much in them, or a shape or a colour that means nothing here. */
export function diagramProblems(root, paths) {
  const guide = read(root, 'docs/contributing/documentation.md')
  const colours = new Set(guide.match(/classDef .+/g))
  return paths.flatMap((path) =>
    blocksOf(read(root, path), 'mermaid').flatMap((diagram) => {
      const own = diagram.match(/classDef .+/g) ?? []
      const drawn = diagram.replace(/^\s*classDef .+$/gm, '')
      const nodes = [...drawn.matchAll(NODE)]
      const used = [...drawn.matchAll(/:::(\w+)/g)].map(([, name]) => name)
      return [
        ...(nodes.length > BOXES
          ? [`${path} has a diagram with ${nodes.length} boxes, and the limit is ${BOXES}.`]
          : []),
        ...nodes
          .filter(([, , shape]) => !SHAPES.includes(shape))
          .map(([, name]) => `${path} has a diagram where ${name} has a shape with no meaning.`),
        ...own
          .filter((line) => !colours.has(line))
          .map((line) => `${path} has a diagram with another colour: ${line}`),
        ...used
          .filter((name) => !own.some((line) => line.startsWith(`classDef ${name} `)))
          .map((name) => `${path} has a diagram that does not say the colour of ${name}.`),
      ]
    }),
  )
}
