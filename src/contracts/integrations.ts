// Config and doctor expose the same portable binding and proposal shapes (#309).
import { array, object, oneOf, string } from './schema.js'

export const integrationBinding = object({
  point: string,
  channel: oneOf('command', 'person', 'client-tool', 'repository-skill', 'none'),
  source: string,
})
export const recipeProposal = object({
  recipe: string,
  evidence: array(string),
  unbound: array(string),
  command: string,
})
