// The form of the documentation: its order, its links from page to page and its limits. A page of 2,000
// lines grew one paragraph at a time, and no review saw it, so the gate looks at it instead.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

export const INDEX = 'docs/README.md'
/** Every page in the order of reading. The index only leads to the ones that people look for first. */
export const LIST = 'docs/pages.md'
const COMMANDS = 'docs/reference/commands.md'
const SKILLS = 'docs/reference/skills.md'
const LINES = 300
const WORDS = 80
const COMMAND = 'run npm run docs.'
const CONTENTS = ['<!-- contents: npm run docs writes them -->', '<!-- end of the contents -->']
const TRAIL = '<!-- trail: npm run docs writes it -->'
const REFERENCE = ['Reference', `${LIST}#reference`]
/** Where a page is, by its folder. The first one that fits is the closest. */
const PLACES = [
  ['docs/steps/', [['The steps', `${INDEX}#the-steps`]]],
  ['docs/stories/', [['Stories', `${LIST}#stories`]]],
  ['docs/guides/', [['Guides', `${LIST}#guides`]]],
  ['docs/reference/commands/', [REFERENCE, ['Commands', COMMANDS]]],
  ['docs/reference/skills/', [REFERENCE, ['Skills', SKILLS]]],
  ['docs/reference/settings/', [REFERENCE, ['Settings', 'docs/reference/settings.md']]],
  ['docs/reference/', [REFERENCE]],
  ['docs/extending/', [['Extending', `${LIST}#extending`]]],
  ['docs/contributing/', [['Contributing', `${LIST}#contributing`]]],
]
const NAVIGATION = '<!-- navigation: npm run docs writes it -->'

const read = (root, path) => readFileSync(join(root, path), 'utf8')

/** Whether each line is text, and not part of a block of code. */
function prose(lines) {
  let fence = ''
  return lines.map((line) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (!marker) return !fence
    if (!fence) fence = marker
    else if (marker[0] === fence[0] && marker.length >= fence.length) fence = ''
    return false
  })
}

/** The name that GitHub gives to a heading. */
export function anchorOf(title) {
  return title
    .toLowerCase()
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s+/g, '-')
}

/** The page of each command and of each skill, which their own list has and the one of all does not repeat. */
function pagesIn(root, list) {
  if (!existsSync(join(root, list))) return []
  const named = /^\| \[`?(wl[ -][a-z-]+)`?\]\(((?:commands|skills)\/[a-z-]+\.md)\)/gm
  return [...read(root, list).matchAll(named)].map(([, title, path]) => ({
    title,
    path: posix.join('docs/reference', path),
  }))
}

/** The pages in the order in which the list has them, which is also the order of reading. */
export function pagesOf(root) {
  return [...read(root, LIST).matchAll(/^- \[([^\]]+)\]\(([^)#\s]+)\)/gm)].flatMap(
    ([, title, path]) => {
      const page = posix.join('docs', path)
      return [
        { title, path: page },
        ...(page === COMMANDS || page === SKILLS ? pagesIn(root, page) : []),
      ]
    },
  )
}

/** A page without what the command writes in it. */
function written(given) {
  const text = given.startsWith(TRAIL) ? given.slice(given.indexOf('\n\n') + 2) : given
  const [start, end] = CONTENTS
  const from = text.indexOf(start)
  const to = text.indexOf(end)
  const body =
    from < 0 || to < from ? text : text.slice(0, from) + text.slice(to + end.length).trimStart()
  return `${body.split(NAVIGATION)[0].trimEnd()}\n`
}

function contentsOf(text) {
  const lines = text.split('\n')
  const isText = prose(lines)
  const titles = lines.flatMap((line, index) =>
    isText[index] ? (/^## (.+)$/.exec(line)?.[1] ?? []) : [],
  )
  if (titles.length < 2) return null
  const [start, end] = CONTENTS
  return [
    start,
    '## Table of contents',
    '',
    ...titles.map((title) => `- [${title}](#${anchorOf(title)})`),
    end,
  ].join('\n')
}

/** Where the page is, from the front page of the repository down to itself. */
function trailOf(path, title, link) {
  const parts = PLACES.find(([folder]) => path.startsWith(folder))?.[1] ?? []
  const above = [['wholeloop', 'README.md'], ['Documentation', INDEX], ...parts]
  const steps = above.filter(([, to]) => to !== path).map(([name, to]) => link(to, name))
  return `${TRAIL}\n${[...steps, `**${title}**`].join(' › ')}`
}

/** A page as it should be: with the place where it is, its contents and the way to its neighbours. */
export function pageDocument(root, path, text) {
  const pages = pagesOf(root)
  const place = pages.findIndex((page) => page.path === path)
  let body = written(text)
  const contents = contentsOf(body)
  // They go after what the page says about itself, so that a reader knows first whether it is the right one.
  if (contents) body = body.replace(/\n## /, `\n${contents}\n\n## `)
  const link = (to, name) => `[${name}](${posix.relative(posix.dirname(path), to)})`
  const own = { [INDEX]: 'Documentation', [LIST]: 'All the pages' }[path]
  if (own) return `${trailOf(path, own, link)}\n\n${body}`
  if (place < 0) return body
  const before = pages[place - 1]
  const after = pages[place + 1]
  const steps = [
    ...(before ? [link(before.path, `← ${before.title}`)] : []),
    link(LIST, 'All the pages'),
    ...(after ? [link(after.path, `${after.title} →`)] : []),
  ]
  return `${trailOf(path, pages[place].title, link)}\n\n${body}\n${NAVIGATION}\n\n---\n\n${steps.join(' · ')}\n`
}

/** The paragraphs, each item of a list as one, with the line where they start. */
function paragraphs(text) {
  const lines = text.split('\n')
  const isText = prose(lines)
  const found = []
  let current = null
  lines.forEach((given, index) => {
    // What a client says is quoted, and it has paragraphs too.
    const line = given.replace(/^> ?/, '')
    const outside = !isText[index] || !line.trim() || /^\s*(\||#{1,6} |<!--)/.test(line)
    if (outside || /^\s*([-*]|\d+\.) /.test(line)) current = null
    if (outside) return
    if (!current) {
      current = { line: index + 1, words: 0 }
      found.push(current)
    }
    current.words += line.trim().split(/\s+/).length
  })
  return found
}

/** Every page of docs, also the ones that nothing links. */
export function documentPages(root) {
  return readdirSync(join(root, 'docs'), { recursive: true })
    .filter((file) => file.endsWith('.md'))
    .map((file) => posix.join('docs', ...file.split(/[\\/]/)))
    .sort()
}

/** What is wrong with the form of the pages. The generated ones are as long as what they list. */
export function pageProblems(root, generated) {
  const listed = new Set(pagesOf(root).map(({ path }) => path))
  return documentPages(root).flatMap((path) => {
    const text = read(root, path)
    const problems = []
    if (path !== INDEX && path !== LIST && !listed.has(path))
      problems.push(`${path} is not in ${LIST}. Add it to its part, with one line.`)
    if (pageDocument(root, path, text) !== text)
      problems.push(`The links or the contents of ${path} are old; ${COMMAND}`)
    if (generated.includes(path)) return problems
    const own = written(text).trimEnd().split('\n').length
    if (own > LINES)
      problems.push(
        `${path} has ${own} lines, and the limit is ${LINES}. Move one of its tasks to a page of its own.`,
      )
    for (const { line, words } of paragraphs(text))
      if (words > WORDS)
        problems.push(
          `${path}:${line} has a paragraph of ${words} words, and the limit is ${WORDS}. Split it, or write a list or a table.`,
        )
    return problems
  })
}

/** Pages that wl looks for in the repository of a person, and are not of this documentation. */
const THEIRS = ['docs/review-checklist.md']

/** The pages that a text for people or models names, and that do not exist. */
export function missingPages(root, folders) {
  return folders.flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true })
      .filter((file) => /\.(ts|md)$/.test(file))
      .flatMap((file) => {
        const path = join(folder, file)
        const named = read(root, path).match(/(?<![\w/.-])docs\/[\w/-]+\.md/g) ?? []
        return [...new Set(named)]
          .filter((page) => !THEIRS.includes(page) && !existsSync(join(root, page)))
          .map((page) => `${path} names ${page}, which does not exist.`)
      }),
  )
}
