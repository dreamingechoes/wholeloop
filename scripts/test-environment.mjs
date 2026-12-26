// What the tests need from the machine, looked at before they start. A sandbox that forbids it would
// otherwise give more than a hundred failures that look like defects of the project (#666).
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:net'

const NEXT = 'Allow them, or run it outside the sandbox.'

/** Why no local port can be opened, or null. The fixture host and the page both need one. */
const ports = () =>
  new Promise((resolve) => {
    const server = createServer()
    server.on('error', ({ code, message }) => resolve(code ?? message))
    server.listen(0, '127.0.0.1', () => server.close(() => resolve(null)))
  })

/** Why the processes cannot be read, or null. Recovery tells a live process from a reused id with it. */
function processes() {
  const args = ['-o', 'ppid=', '-o', 'comm=', '-p', String(process.pid)]
  try {
    const options = { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
    return execFileSync('ps', args, options).trim() ? null : 'it says nothing of this process'
  } catch ({ code, status }) {
    return code ?? `it ended with ${status}`
  }
}

/** The lines for the person when something is missing, all of it at once, or null. */
export async function missingFromEnvironment() {
  const port = await ports()
  const listing = processes()
  const missing = [
    ...(port ? [`  local ports   127.0.0.1 cannot be opened (${port})`] : []),
    ...(listing ? [`  processes     ps cannot be used (${listing})`] : []),
  ]
  return missing.length ? ['This environment cannot run the tests:', ...missing, NEXT] : null
}
