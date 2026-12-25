// Writes the page of wl view with invented work, to look at it in a browser and to take the picture
// of the README: node scripts/example-page.mjs <file>.
import { writeFileSync } from 'node:fs'
import { buildSync } from 'esbuild'
import { readPage } from './page.mjs'

const file = process.argv[2]
if (!file) throw new Error('Name the file to write: node scripts/example-page.mjs <file>')
const root = new URL('..', import.meta.url).pathname
const { outputFiles } = buildSync({
  stdin: {
    contents: `export { example } from './test/view/page-data.ts'
export { pageWith } from './src/view/write.ts'`,
    resolveDir: root,
  },
  define: { __WL_PAGE__: JSON.stringify(readPage(root)) },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const code = Buffer.from(outputFiles[0].contents).toString('base64')
const { example, pageWith } = await import(`data:text/javascript;base64,${code}`)
writeFileSync(file, pageWith(example))
