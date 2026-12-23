// Entry point of the bundled wl binary.
import { processIo } from './io.js'
import { run } from './run.js'

// A reader such as head can close the pipe before a long output ends. That is not an error of wl.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error
  process.exit()
})

process.exitCode = await run(process.argv.slice(2), processIo())
