// The first file of the wl binary. Reading the rest of wl is most of what a short command takes, so Node
// keeps its compiled code for the next time (#720).
import { enableCompileCache } from 'node:module'
import { compiledRoot } from '../state/location.js'

try {
  // Where the folder cannot be written, Node goes on without it and says nothing. The tour promises
  // to leave nothing behind, so it takes a moment more instead.
  if (process.argv[2] !== 'tour') enableCompileCache(compiledRoot(process.env))
} catch {
  // Without a home there is no place for it.
}
// A path that the types and the bundler leave alone: scripts/build.mjs writes the file beside this one.
await import(new URL('./core.mjs', import.meta.url).href)
