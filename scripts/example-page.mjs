// Writes a page with invented work, to look at it in a browser and to take the pictures of the README:
// node scripts/example-page.mjs [--proof] <file>. With --proof it is the page of one change.
import { readFileSync, writeFileSync } from 'node:fs'
import { buildSync } from 'esbuild'
import { readPage, readProof } from './page.mjs'

const [first, second] = process.argv.slice(2)
const proof = first === '--proof'
const file = proof ? second : first
if (!file) throw new Error('Name the file: node scripts/example-page.mjs [--proof] <file>')
const root = new URL('..', import.meta.url).pathname
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const { outputFiles } = buildSync({
  stdin: {
    contents: proof
      ? `import { proof } from './test/view/proof-data.ts'
import { proofPage } from './src/view/proof/file.ts'
export const page = () => proofPage(proof)`
      : `import { example } from './test/view/page-data.ts'
import { pageWith } from './src/view/write.ts'
export const page = () => pageWith(example)`,
    resolveDir: root,
  },
  define: {
    __WL_PAGE__: JSON.stringify(readPage(root)),
    __WL_PROOF__: JSON.stringify(readProof(root)),
    __WL_VERSION__: JSON.stringify(version),
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const code = Buffer.from(outputFiles[0].contents).toString('base64')
const { page } = await import(`data:text/javascript;base64,${code}`)
writeFileSync(file, page())
