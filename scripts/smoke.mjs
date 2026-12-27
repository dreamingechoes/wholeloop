// Bundle the smoke runner in memory so the normal CLI build and gate stay independent of it.
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { readGuides, readSkills } from './skills.mjs'
import { readStandIns } from './stand-ins.mjs'
import { readStates } from './states.mjs'

const bundle = await build({
  entryPoints: ['measure/smoke/run.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  // The trace uses the bundled skill names to identify installed reference directories.
  define: {
    __WL_GUIDES__: JSON.stringify(readGuides('.')),
    __WL_SKILLS__: JSON.stringify(readSkills('.')),
    __WL_STAND_INS__: JSON.stringify(readStandIns('.')),
    __WL_STATES__: JSON.stringify(readStates('.')),
    __WL_VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version),
  },
  write: false,
})
const [module] = bundle.outputFiles
const { main } = await import(
  `data:text/javascript;base64,${Buffer.from(module.contents).toString('base64')}`
)
process.exitCode = await main(process.argv.slice(2))
