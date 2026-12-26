// The scripts of the measurements decide in the place of a person, in projects that they invented (#704).
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/** The environment of one wl command that the scripted person runs in a terminal of their own. */
export const asPerson = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...env,
  NODE_OPTIONS: `--import=${pathToFileURL(resolve('measure/smoke/person.mjs'))}`,
})
