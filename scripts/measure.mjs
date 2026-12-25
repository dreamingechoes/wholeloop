// Entry point for npm run measure and each measure:<name>: bundles the module it is given and runs it
// in this same process, so a stop signal reaches the code that owns the client's process group. The
// bundle stays in memory, because a file would be left behind by an interrupted run.
import { build } from 'esbuild'
import { readGuides, readSkills } from './skills.mjs'

const [entry = '', ...args] = process.argv.slice(2)
const bundle = await build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  write: false,
  define: {
    __WL_SKILLS__: JSON.stringify(readSkills('.')),
    __WL_GUIDES__: JSON.stringify(readGuides('.')),
  },
  logLevel: 'warning',
})
const [module] = bundle.outputFiles
const { main } = await import(
  `data:text/javascript;base64,${Buffer.from(module.contents).toString('base64')}`
)
process.exitCode = await main(args)
