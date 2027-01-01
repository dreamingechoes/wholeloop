// Locate executables without invoking them, for installation checks and recipe detection.
import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'

/** Whether this path is a program that can be started now. A link counts when it leads to one. */
export function canRun(file: string): boolean {
  try {
    accessSync(file, constants.X_OK)
    return statSync(file).isFile()
  } catch {
    return false
  }
}

/**
 * Where a program is, or null. It looks at the file and does not run it, so finding it does not
 * prove that it works.
 */
export function findOnPath(name: string, env: NodeJS.ProcessEnv): string | null {
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (!dir) continue
    const file = join(dir, name)
    if (canRun(file)) return file
  }
  return null
}
