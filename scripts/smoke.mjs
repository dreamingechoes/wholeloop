// Bundle the smoke runner in memory so the normal CLI build and gate stay independent of it.
import { build } from 'esbuild'

const bundle = await build({
  entryPoints: ['measure/smoke/run.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  write: false,
})
const [module] = bundle.outputFiles
const { main } = await import(
  `data:text/javascript;base64,${Buffer.from(module.contents).toString('base64')}`
)
process.exitCode = await main(process.argv.slice(2))
