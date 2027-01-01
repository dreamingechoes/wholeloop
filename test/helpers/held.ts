// Keeps the records of a client for itself, as another conversation does while it writes them.
import { spawn } from 'node:child_process'
import { once } from 'node:events'

/**
 * `ended` is when the file is free again. It is opened in the way where whoever reads waits for whoever writes.
 * Other ways let both work at once, and would not prove that wl waits.
 */
export async function held(path: string, ms: number) {
  // Another process holds the lock, because a wait in this one would also stop its release.
  const writer = spawn(
    process.execPath,
    [
      '-e',
      `const db = new (require('node:sqlite').DatabaseSync)(process.argv[1])
db.exec('PRAGMA journal_mode = DELETE')
db.exec('BEGIN EXCLUSIVE')
console.log('locked')
setTimeout(() => db.exec('COMMIT'), Number(process.argv[2]))`,
      path,
      String(ms),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const ended = once(writer, 'exit')
  await once(writer.stdout, 'data')
  return { ended }
}
