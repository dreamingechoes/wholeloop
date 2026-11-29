// Bundles the CLI into one dependency-free file so it can be installed and run with plain Node.
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { readSkills } from './skills.mjs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

await build({
  entryPoints: ['src/cli/main.ts'],
  outfile: 'dist/wl.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: '#!/usr/bin/env node' },
  define: {
    __WL_VERSION__: JSON.stringify(version),
    __WL_SKILLS__: JSON.stringify(readSkills(new URL('..', import.meta.url).pathname)),
  },
  logLevel: 'warning',
})
