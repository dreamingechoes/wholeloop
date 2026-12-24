// macOS inspects every new executable the first time it runs, which costs more than most fixture
// commands do. The test run keeps one copy of each script and links it into every fixture.
import { createHash } from 'node:crypto'
import { existsSync, linkSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// A script that names this Node starts without looking for it on the PATH. The first line of a script
// has a short limit on Linux and takes no spaces, so a long or unusual path stays as it was.
const ANY_NODE = /^#!\/usr\/bin\/env node\n/
const THIS_NODE = /^[\w./-]{1,100}$/.test(process.execPath) ? `#!${process.execPath}\n` : '$&'

/**
 * Adds or replaces one command. A linked script finds its fixture through the path it was called
 * by, never through its own.
 */
export function writeExecutable(path: string, text: string): void {
  const shared = process.env.WL_TEST_REPO_SEEDS
  const content = text.replace(ANY_NODE, THIS_NODE)
  rmSync(path, { force: true })
  if (!shared) {
    writeFileSync(path, content, { mode: 0o755 })
    return
  }
  const file = join(shared, `command-${createHash('sha256').update(content).digest('hex')}`)
  if (!existsSync(file)) publish(shared, file, content)
  symlinkSync(file, path)
}

/** Read-only, so a case that writes through its link fails instead of changing other fixtures. */
function publish(shared: string, file: string, content: string): void {
  const pending = mkdtempSync(join(shared, 'pending-'))
  try {
    writeFileSync(join(pending, 'command'), content, { mode: 0o555 })
    // A rename would replace a copy that another worker has already published and run.
    linkSync(join(pending, 'command'), file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  } finally {
    rmSync(pending, { recursive: true, force: true })
  }
}

/** A `ps` that shows a person's terminal as the parent. When a process started is still real. */
export const LOGIN =
  '#!/bin/bash\ncase "$*" in *lstart*) exec /bin/ps "$@" ;; esac\nprintf "1 login\\n"\n'
