// While wl drives a run whose turns are in an environment, Git starts no program of the repository here
// (#609). A hook usually calls a script of the checkout, and the turn can have written that script.
import { withoutPrograms } from '../shared/isolated.js'
import { agentEnvironment } from './environment.js'

let runs = 0
let before: NodeJS.ProcessEnv = {}

/** The factory drives several runs at once, so the last one that ends puts everything back. */
export function quietGit(root: string, env: NodeJS.ProcessEnv): () => void {
  if (!agentEnvironment(root, env)) return () => {}
  if (runs === 0) {
    const added = withoutPrograms(process.env)
    before = Object.fromEntries(Object.keys(added).map((name) => [name, process.env[name]]))
    Object.assign(process.env, added)
  }
  runs += 1
  return () => {
    runs -= 1
    if (runs) return
    for (const [name, value] of Object.entries(before))
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
  }
}
