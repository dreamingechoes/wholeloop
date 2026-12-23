// Entry point for npm run measure: bundles measure/run.ts and runs it in this same process, so a
// stop signal reaches the code that owns the client's process group. The bundle stays in memory,
// because a file would be left behind by an interrupted run.
import { build } from 'esbuild'

const bundle = await build({
  entryPoints: ['measure/run.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  write: false,
  logLevel: 'warning',
})
const [module] = bundle.outputFiles
const { main } = await import(
  `data:text/javascript;base64,${Buffer.from(module.contents).toString('base64')}`
)
process.exitCode = await main(process.argv.slice(2))
