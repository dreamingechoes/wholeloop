// The README of the package (#717). npm has no folder of the repository beside the page, so each address
// becomes a complete one, with the tag of its version: the page of an old version keeps its images.
import { posix } from 'node:path'

const REPOSITORY = 'dreamingechoes/wholeloop'
export const RAW = `https://raw.githubusercontent.com/${REPOSITORY}`
export const SITE = `https://github.com/${REPOSITORY}`

/** An address that already works anywhere, or that stays in the same page. */
const anywhere = (address) => /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(address)

/** The text without its blocks of code, where nothing is an address. */
const withoutCode = (text) =>
  text.replace(/^(`{3,}|~{3,})[\s\S]*?^\1`*\s*$/gm, '').replace(/`[^`\n]*`/g, '')

/** Changes each address outside of code. `change` gets it with whether it is of an image. */
function eachAddress(text, change) {
  const code = /^(`{3,}|~{3,})[\s\S]*?^\1`*\s*$|`[^`\n]*`/gm
  const inText = (piece) =>
    piece
      .replace(
        /(!?)\[((?:!\[[^\]]*\]\([^)]*\)|[^\]])*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g,
        (_, image, label, address, title) =>
          `${image}[${label.includes('](') ? inText(label) : label}](${change(address, image === '!')}${title})`,
      )
      .replace(
        /(<(img|a|source|video)\b[^>]*?\s(?:src|href|srcset)=")([^"]+)(")/gi,
        (_, start, tag, address, end) => start + change(address, tag.toLowerCase() !== 'a') + end,
      )
      .replace(/^(\[[^\]]+\]:\s+)(\S+)/gm, (_, start, address) => start + change(address, false))
  let out = ''
  let from = 0
  for (const match of text.matchAll(code)) {
    // An address can be around code, as in [`wl`](page.md), so only a block separates two texts.
    if (!/^[`~]{3}/.test(match[0])) continue
    out += inText(text.slice(from, match.index)) + match[0]
    from = match.index + match[0].length
  }
  return out + inText(text.slice(from))
}

/**
 * The page with every address complete. `files` is what the commit of `tag` has, and an address to
 * anything else is a problem and not a link that nobody can follow.
 */
export function packedReadme(text, tag, files) {
  const has = new Set(files)
  const folders = new Set(files.flatMap((file) => foldersOf(file)))
  const problems = []
  const page = eachAddress(text, (address, image) => {
    if (anywhere(address)) return address
    const [, path = '', rest = ''] = /^([^?#]*)(.*)$/.exec(address) ?? []
    const file = posix.normalize(path).replace(/^\.\//, '').replace(/\/$/, '')
    if (!has.has(file) && !folders.has(file)) {
      problems.push(`The README names ${path}, which the commit does not have.`)
      return address
    }
    if (image) return `${RAW}/${tag}/${file}`
    return `${SITE}/${folders.has(file) ? 'tree' : 'blob'}/${tag}/${file}${rest}`
  })
  return { page, problems: [...problems, ...pageProblems(page)] }
}

const foldersOf = (file) => {
  const parent = posix.dirname(file)
  return parent === '.' ? [] : [parent, ...foldersOf(parent)]
}

/** What npm would show in another way than GitHub, or not at all. */
export function pageProblems(page) {
  const problems = []
  if (/^\s*(?:`{3,}|~{3,})\s*mermaid/im.test(page))
    problems.push('The README has a Mermaid diagram, and npm shows its code. Draw it as an SVG.')
  if (/<(?:picture|source)\b/i.test(withoutCode(page)))
    problems.push(
      'The README has a picture with one version for each theme, and npm can show the wrong one. Use one image with its own background.',
    )
  eachAddress(page, (address) => {
    if (!anywhere(address))
      problems.push(`The README has the relative address ${address}, which npm cannot follow.`)
    return address
  })
  return problems
}

/** The files of the repository that the page names with a complete address. */
export function filesOfPage(page, tag) {
  const starts = [`${RAW}/${tag}/`, `${SITE}/blob/${tag}/`, `${SITE}/tree/${tag}/`]
  const found = []
  eachAddress(page, (address) => {
    const start = starts.find((one) => address.startsWith(one))
    if (start) found.push(address.slice(start.length).replace(/[?#].*$/, ''))
    return address
  })
  return found
}

const LINES = 350
const WORDS = 80

/** The front page has one complete example. Each other case that somebody adds makes it harder to finish. */
export function limitProblems(text) {
  const lines = text.trimEnd().split('\n').length
  const long = withoutCode(text)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+\.) |\|)/)
    .filter((part) => part.split(/\s+/).filter(Boolean).length > WORDS)
  return [
    ...(lines > LINES
      ? [
          `The README has ${lines} lines, and the limit is ${LINES}. Move what only some people need to docs.`,
        ]
      : []),
    ...long.map(
      (part) =>
        `The README has a paragraph of over ${WORDS} words, which begins with: ${part.trim().slice(0, 60)}`,
    ),
  ]
}
