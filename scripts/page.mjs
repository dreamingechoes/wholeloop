// Builds the page of wl view into one text (#601), which the binary carries as it does with skills.
// The page is a file without a server, so its style and its script have to be inside it.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildSync, transformSync } from 'esbuild'

const digest = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

const styleOf = (file) =>
  transformSync(readFileSync(file, 'utf8'), { loader: 'css', minify: true }).code.trim()

function filled(file, places) {
  let page = readFileSync(file, 'utf8')
  for (const [before, text] of places) {
    if (page.split(before).length !== 2) throw new Error(`The page needs one ${before}`)
    page = page.replace(before, () => before + text)
  }
  return page
}

/** The page with a place for its data. Its policy allows this style and this script by their hash. */
export function readPage(root) {
  const dir = join(root, 'src', 'view', 'page')
  const built = buildSync({
    entryPoints: [join(dir, 'main.ts')],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    write: false,
    logLevel: 'warning',
  })
  const script = built.outputFiles[0].text.trim()
  const style = styleOf(join(dir, 'page.css'))
  const policy = [
    "default-src 'none'",
    `style-src ${digest(style)}`,
    `script-src ${digest(script)}`,
    'img-src data:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
  return filled(join(dir, 'index.html'), [
    ['http-equiv="Content-Security-Policy" content="', policy],
    ['<style>', style],
    ['id="data">', '__DATA__'],
    ['<script>', script],
  ])
}

/**
 * How the page is drawn, in one word (#686). Two pages with the same one say the same data in the same
 * way, so a text can be compared with its data. The version of wl cannot tell it: it changes for other
 * reasons, and not for each change of the page before a release.
 */
function formOf(dir) {
  const { outputFiles } = buildSync({
    ...{ entryPoints: [join(dir, 'page.ts')], bundle: true, minify: true, write: false },
    ...{ format: 'esm', platform: 'node', target: 'es2022', logLevel: 'warning' },
  })
  const hash = createHash('sha256').update(outputFiles[0].contents)
  for (const name of ['proof.html', 'proof.css']) hash.update(readFileSync(join(dir, name)))
  return hash.digest('hex').slice(0, 16)
}

/** The page of a proof (#685), which has no script: only its style is allowed. */
export function readProof(root) {
  const dir = join(root, 'src', 'view', 'proof')
  const style = styleOf(join(dir, 'proof.css'))
  const policy = [
    "default-src 'none'",
    `style-src ${digest(style)}`,
    'img-src data:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
  return filled(join(dir, 'proof.html'), [
    ['http-equiv="Content-Security-Policy" content="', policy],
    ['<style>', style],
    ['name="wholeloop-page" content="', formOf(dir)],
    ['id="proof">', '__DATA__'],
  ])
}
