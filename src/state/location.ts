// Where the per-user store and the working folders live. Platform differences stay here (#6, #460).
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

const homeOf = (env: NodeJS.ProcessEnv, variable: string) => {
  const home = env.HOME ?? env.USERPROFILE
  if (!home) throw new Error(`Cannot find the home directory; set ${variable}.`)
  return home
}

/**
 * The folder of the records of this person. `WHOLELOOP_HOME` wins over the usual place of each
 * system. It creates nothing.
 */
export function storeRoot(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string {
  if (env.WHOLELOOP_HOME) return env.WHOLELOOP_HOME
  const home = homeOf(env, 'WHOLELOOP_HOME')
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'wholeloop')
  return join(env.XDG_STATE_HOME || join(home, '.local', 'state'), 'wholeloop')
}

/**
 * The folder that holds the specs and build checkouts of every repository. It is apart from the
 * store: clients are allowed to edit here, and the record of what happened must stay out of their
 * reach (#460).
 */
export function projectsRoot(env: NodeJS.ProcessEnv): string {
  if (env.WHOLELOOP_PROJECTS) return resolve(env.WHOLELOOP_PROJECTS)
  if (env.WHOLELOOP_HOME) return resolve(env.WHOLELOOP_HOME, 'projects')
  return join(homeOf(env, 'WHOLELOOP_PROJECTS'), '.wholeloop', 'projects')
}

/** The questions that a person wrote for the reviews of every repository (#522). */
export function anglesRoot(env: NodeJS.ProcessEnv): string {
  if (env.WHOLELOOP_HOME) return resolve(env.WHOLELOOP_HOME, 'angles')
  return join(homeOf(env, 'WHOLELOOP_HOME'), '.wholeloop', 'angles')
}

/** The guides that a person wrote for the steps of every repository (#583). */
export function guidesRoot(env: NodeJS.ProcessEnv): string {
  if (env.WHOLELOOP_HOME) return resolve(env.WHOLELOOP_HOME, 'guides')
  return join(homeOf(env, 'WHOLELOOP_HOME'), '.wholeloop', 'guides')
}

/**
 * Where Node keeps the compiled code of `wl` (#720). It is a folder of this person and not the temporary
 * one, where others, or a turn of a model in its sandbox, could leave code for `wl` to run.
 */
export function compiledRoot(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string {
  const home = homeOf(env, 'HOME')
  if (platform === 'darwin') return join(home, 'Library', 'Caches', 'wholeloop')
  return join(env.XDG_CACHE_HOME || join(home, '.cache'), 'wholeloop')
}

/** A path as Git reports it, with links resolved, also when its last folders do not exist yet. */
export function realPath(path: string): string {
  if (existsSync(path)) return realpathSync(path)
  const parent = dirname(path)
  return parent === path ? path : join(realPath(parent), basename(path))
}

const current = new AsyncLocalStorage<NodeJS.ProcessEnv>()

/**
 * The environment of the command being run. Every path of a piece of work depends on it, and
 * passing it through each helper that names a file would touch most of the code.
 */
export const withLocationEnv = <T>(env: NodeJS.ProcessEnv, run: () => T): T => current.run(env, run)

/**
 * The variables that decide where things live. They are the ones of the process, unless a trial or
 * a test runs inside a home of its own.
 */
export const locationEnv = (): NodeJS.ProcessEnv => current.getStore() ?? process.env
