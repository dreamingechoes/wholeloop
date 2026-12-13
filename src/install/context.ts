// Configuration readers and the installer resolve the same client home and repository.
import { homedir } from 'node:os'
import type { Io } from '../cli/io.js'
import { mainRoot } from '../shared/git.js'
import type { AdapterContext } from './adapter.js'

export function adapterContext(io: Io): AdapterContext {
  return { home: io.env.HOME || homedir(), env: io.env, root: mainRoot(io.cwd), cwd: io.cwd }
}
