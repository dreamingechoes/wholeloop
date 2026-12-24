// Finds a program on the PATH before it is started. On macOS, Node looks for a bare name by trying to
// start it in every folder, which takes longer than reading a file in each of them.
import { accessSync, constants, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

/** The path of a program, or its name when only the system can tell, so its own error is kept. */
export function program(name: string, env: NodeJS.ProcessEnv = process.env): string {
  for (const folder of (env.PATH ?? '').split(':')) {
    // An empty or relative entry depends on the folder where the program starts.
    if (!isAbsolute(folder)) return name
    const path = join(folder, name)
    try {
      accessSync(path, constants.X_OK)
      if (statSync(path).isFile()) return path
    } catch {
      // Not in this folder.
    }
  }
  return name
}
