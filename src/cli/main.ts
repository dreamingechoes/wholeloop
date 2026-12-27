// Entry point of the bundled wl binary.
import { interrupted } from '../shared/interrupt.js'
import { processIo } from '../shared/io.js'
import { run } from './run.js'

// A reader such as head can close the pipe before a long output ends. That is not an error of wl.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  // A closed terminal cannot be written to either, and what wl started still has to end.
  if (interrupted()) return
  if (error.code !== 'EPIPE') throw error
  process.exit()
})
process.stderr.on('error', (error) => {
  if (!interrupted()) throw error
})

process.exitCode = await run(process.argv.slice(2), processIo())
