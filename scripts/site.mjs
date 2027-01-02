// Puts the page of wholeloop together in a folder: node scripts/site.mjs <folder> [tag]. The example and its
// picture are made from the code, so the repository has no second copy of them that could be of another version.
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { formLinks } from './documentation.mjs'
import { SITE } from './front-page.mjs'

const VERSION = '<!-- version -->'
/** The page shows the picture also when somebody opens the file of the repository. */
const PICTURE = '../docs/images/view.svg'
const MADE = ['example.html']

const plain = (html) =>
  html
    .replace(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .trim()

/** What the page tells to write in a terminal or in a client, each one once. */
export function pageCommands(html) {
  const shown = [...html.matchAll(/<code>([\s\S]*?)<\/code>/g)]
    .flatMap(([, code = '']) => code.split('\n'))
    .map(plain)
    .filter((line) => /^(?:wl|npm|\/wl-\w+)\b/.test(line) && line !== 'wl')
  return [...new Set(shown)]
}

/** What the page would ask from another address when somebody opens it. A link asks nothing until it is followed. */
function asked(html, css) {
  const tags = html.matchAll(
    /<(?!a\b)[a-z]+\b[^>]*?\s(?:src|srcset|href|data|action|poster)="([^"]*)"/gi,
  )
  const styles = `${css}\n${html}`.matchAll(/(?:url\(|@import\s+)["']?([^"')\s;]+)/gi)
  return [...tags, ...styles]
    .map(([, address = '']) => address)
    .filter((address) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(address))
}

/** The links of the page that lead nowhere, what it asks from elsewhere and what would run in it. */
export function siteProblems(root, html, css) {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id))
  const near = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)]
    .map(([, address = '']) => address)
    .filter((address) => !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(address))
    .filter((address) =>
      address.startsWith('#')
        ? !ids.has(address.slice(1))
        : !MADE.includes(address) && !existsSync(join(root, 'site', address)),
    )
  return [
    ...near.map((address) => `${address} leads nowhere.`),
    ...formLinks(root, 'site/index.html', html).map((found) => `${found} leads nowhere.`),
    ...asked(html, css).map((address) => `The page asks ${address} from another address.`),
    ...(/<script\b|\son\w+=/i.test(html) ? ['The page runs something of its own.'] : []),
  ]
}

/** Writes the page, its example and its picture. With a tag, its links lead to the documentation of that version. */
export function writeSite(root, to, tag) {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  if (tag && tag !== `v${version}`)
    throw new Error(
      `The page is of ${version}, and the tag is ${tag}. Use the tag of this version.`,
    )
  const html = readFileSync(join(root, 'site/index.html'), 'utf8')
  for (const part of [VERSION, PICTURE])
    if (!html.includes(part)) throw new Error(`site/index.html does not have ${part}`)
  const problems = siteProblems(root, html, readFileSync(join(root, 'site/site.css'), 'utf8'))
  if (problems.length) throw new Error(problems.join('\n'))
  cpSync(join(root, 'site'), to, { recursive: true })
  copyFileSync(join(root, PICTURE.slice(3)), join(to, 'view.svg'))
  execFileSync(process.execPath, ['scripts/example-page.mjs', join(to, 'example.html')], {
    cwd: root,
    stdio: 'inherit',
  })
  const page = join(to, 'index.html')
  writeFileSync(
    page,
    html
      .replace(VERSION, version)
      .replace(PICTURE, 'view.svg')
      .replaceAll(`${SITE}/blob/main/`, `${SITE}/blob/${tag ?? 'main'}/`),
  )
  return { version, page }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [folder, tag] = process.argv.slice(2)
  if (!folder) throw new Error('Name the folder: node scripts/site.mjs <folder> [tag]')
  const root = dirname(dirname(fileURLToPath(import.meta.url)))
  const { version, page } = writeSite(root, resolve(folder), tag)
  console.log(`The page of ${version} is made. Open ${page}`)
}
