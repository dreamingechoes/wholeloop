// Bundles the CLI into one dependency-free file so it can be installed and run with plain Node.
import { build } from 'esbuild'
import { definitions } from './definitions.mjs'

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
  define: definitions(new URL('..', import.meta.url).pathname),
  logLevel: 'warning',
})
