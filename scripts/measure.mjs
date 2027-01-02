// Entry point for npm run measure and each measure:<name>: bundles the module it is given and runs it
// in this same process, so a stop signal reaches the code that owns the client's process group. The
// bundle stays in memory, because a file would be left behind by an interrupted run. With --write it is only
// written, for one that runs in a container, where the bundler of this computer does not work.
import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import { readGuides, readSkills } from './skills.mjs'
import { readStandIns } from './stand-ins.mjs'
import { readStates } from './states.mjs'

const given = process.argv.slice(2)
const outfile = given[0] === '--write' ? given.splice(0, 2)[1] : undefined
const [entry = '', ...args] = given
const bundle = await build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  write: false,
  define: {
    __WL_SKILLS__: JSON.stringify(readSkills('.')),
    __WL_STAND_INS__: JSON.stringify(readStandIns('.')),
    __WL_STATES__: JSON.stringify(readStates('.')),
    __WL_GUIDES__: JSON.stringify(readGuides('.')),
    __WL_VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version),
  },
  logLevel: 'warning',
})
const [module] = bundle.outputFiles
if (outfile) writeFileSync(outfile, module.contents)
else {
  const { main } = await import(
    `data:text/javascript;base64,${Buffer.from(module.contents).toString('base64')}`
  )
  process.exitCode = await main(args)
}
