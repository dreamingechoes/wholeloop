// Generate the published contracts without depending on a compiler API at runtime (#311).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'

const bundle = await build({
  entryPoints: ['src/contracts/published.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
})
const [module] = bundle.outputFiles
const { publishedSchemas } = await import(
  `data:text/javascript;base64,${Buffer.from(module.contents).toString('base64')}`
)
mkdirSync('schemas', { recursive: true })
for (const [file, schema] of Object.entries(publishedSchemas())) {
  writeFileSync(join('schemas', file), `${JSON.stringify(schema, null, 2)}\n`)
}
