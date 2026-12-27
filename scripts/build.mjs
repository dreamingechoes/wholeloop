// Bundles the CLI without dependencies, so it can be installed and run with plain Node. It is two files:
// wl.mjs, which starts at once, and core.mjs, which has everything else and is loaded from the compiled code
// that Node keeps. Node only does that for what is loaded after it was asked.
import { dirname, join } from 'node:path'
import { build } from 'esbuild'
import { definitions } from './definitions.mjs'

// --outfile lets the live measurement build its own copy instead of replacing dist/ under tests.
const flag = process.argv.indexOf('--outfile')
const outfile = flag >= 0 ? process.argv[flag + 1] : 'dist/wl.mjs'

const shared = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'warning',
}
await Promise.all([
  build({
    ...shared,
    entryPoints: ['src/cli/start.ts'],
    outfile,
    external: ['./core.mjs'],
    banner: { js: '#!/usr/bin/env node' },
  }),
  build({
    ...shared,
    entryPoints: ['src/cli/main.ts'],
    outfile: join(dirname(outfile), 'core.mjs'),
    define: definitions(new URL('..', import.meta.url).pathname),
  }),
])
