// Whether the places that a brief cites are there (#456). It costs no tokens, so it always runs, and
// it only judges what is clearly a file and a line: any other source is for a reader to check.
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute, join, relative, sep } from 'node:path'

/** What a finding says after "Source:". */
export const sourceOf = (finding: string) => /\bsource:\s*(.*)$/is.exec(finding)?.[1] ?? ''

interface Cited {
  path: string
  from: number
  to: number
}
const PLACE = /^(.+?):(\d+)(?:[-–](\d+))?(?::\d+)?$/
// A name such as example.com:8080 has the shape of a file and a line.
const HOST =
  /^[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|app|local|localhost|test|internal|example)$/i

function placed(text: string): Cited | null {
  const [, path, from, to] = PLACE.exec(text) ?? []
  return path && from ? { path, from: Number(from), to: Number(to ?? from) } : null
}

const target = (root: string, path: string) => (isAbsolute(path) ? path : join(root, path))
function lines(root: string, path: string): number | null {
  try {
    const file = target(root, path)
    if (!statSync(file).isFile()) return null
    const text = readFileSync(file, 'utf8')
    return text.split('\n').length - (text.endsWith('\n') || !text ? 1 : 0)
  } catch {
    return null
  }
}

function outside(root: string, path: string): boolean {
  const away = (from: string, to: string) => {
    const way = relative(from, to)
    return way === '..' || way.startsWith(`..${sep}`) || isAbsolute(way)
  }
  try {
    // A link inside the repository can lead out of it.
    return away(realpathSync(root), realpathSync(target(root, path)))
  } catch {
    return away(root, target(root, path))
  }
}

/** The files and lines that a source names. A quoted command can hold a word of the same shape. */
export function citedPlaces(root: string, source: string): Cited[] {
  const places: Cited[] = []
  const rest = source.replace(/`([^`]+)`/g, (_whole, quoted: string) => {
    if (!/\s/.test(quoted.trim())) return ` ${quoted} `
    const place = placed(quoted.trim())
    if (place && lines(root, place.path) !== null) places.push(place)
    return ' '
  })
  for (const word of rest.split(/[\s"'()[\]<>,;]+/)) {
    const place = placed(word.replace(/[.:!?*]+$/, ''))
    if (!place || place.path.includes('://')) continue
    const { path } = place
    // Without a folder or an extension it can be a time, a port or a version, unless it is there.
    const named = path.includes('/') || /^\.[a-z]\w*$/i.test(extname(path))
    if (lines(root, path) === null && (!named || HOST.test(path))) continue
    places.push(place)
  }
  return places
}

/** What is wrong with the places that one finding cites, one line each. */
export function sourceProblems(root: string, finding: string): string[] {
  return citedPlaces(root, sourceOf(finding)).flatMap(({ path, from, to }) => {
    const cited = `${path}:${from}${to === from ? '' : `-${to}`}`
    const count = lines(root, path)
    const problem = outside(root, path)
      ? 'is outside the repository'
      : count === null
        ? 'is not a file of the repository'
        : from < 1 || to < from
          ? 'is not a range of lines'
          : to > count
            ? `is past the end of the file, which has ${count} ${count === 1 ? 'line' : 'lines'}`
            : null
    return problem ? [`The source ${cited} ${problem}: ${finding}`] : []
  })
}

/** The issues that a source names, as a number or a link, in the order they appear. */
export function citedIssues(source: string): { number?: number; url?: string }[] {
  return [...source.matchAll(/(https?:\/\/[^\s)>\]"'`]+)|(?<![\w/&#])#([1-9]\d*)\b/g)].map(
    ([, url, number]) => (url ? { url: url.replace(/[.,;:]+$/, '') } : { number: Number(number) }),
  )
}
