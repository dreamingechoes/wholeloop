// Entry point for npm run measure: bundles measure/run.ts and runs it in this same process, so a
// stop signal reaches the code that owns the client's process group.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const outfile = join(mkdtempSync(join(tmpdir(), 'wl-measure-bundle-')), 'run.mjs')
await build({
  entryPoints: ['measure/run.ts'],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'warning',
})
const { main } = await import(pathToFileURL(outfile).href)
process.exitCode = await main(process.argv.slice(2))
