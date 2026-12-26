// Bundles the CLI into one dependency-free file so it can be installed and run with plain Node.
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { readConventions } from './conventions.mjs'
import { readPage, readProof } from './page.mjs'
import { readRecipes } from './recipes.mjs'
import { readGuides, readSkills } from './skills.mjs'
import { readStandIns } from './stand-ins.mjs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
// --outfile lets the live measurement build its own copy instead of replacing dist/ under tests.
const flag = process.argv.indexOf('--outfile')
const outfile = flag >= 0 ? process.argv[flag + 1] : 'dist/wl.mjs'

await build({
  entryPoints: ['src/cli/main.ts'],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: '#!/usr/bin/env node' },
  define: {
    __WL_VERSION__: JSON.stringify(version),
    __WL_RECIPES__: JSON.stringify(readRecipes(new URL('..', import.meta.url).pathname)),
    __WL_CONVENTIONS__: JSON.stringify(readConventions(new URL('..', import.meta.url).pathname)),
    __WL_GUIDES__: JSON.stringify(readGuides(new URL('..', import.meta.url).pathname)),
    __WL_PAGE__: JSON.stringify(readPage(new URL('..', import.meta.url).pathname)),
    __WL_PROOF__: JSON.stringify(readProof(new URL('..', import.meta.url).pathname)),
    __WL_SKILLS__: JSON.stringify(readSkills(new URL('..', import.meta.url).pathname)),
    __WL_STAND_INS__: JSON.stringify(readStandIns(new URL('..', import.meta.url).pathname)),
  },
  logLevel: 'warning',
})
