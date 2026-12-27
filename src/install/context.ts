// Configuration readers and the installer resolve the same client home and repository.
import { homedir } from 'node:os'
import { mainRoot } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import type { AdapterContext } from './adapter.js'

/** Where a client has its files, as this process sees it. A worktree counts as its repository. */
export function adapterContext(io: Io): AdapterContext {
  return { home: io.env.HOME || homedir(), env: io.env, root: mainRoot(io.cwd), cwd: io.cwd }
}
