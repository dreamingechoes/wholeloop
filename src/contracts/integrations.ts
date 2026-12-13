// Config and doctor expose the same portable binding and proposal shapes (#309).
import { array, object, oneOf, optional, string } from './schema.js'

export const toolReading = object({ args: string, value: string })
export const clientToolBinding = object({
  point: string,
  channel: oneOf('client-tool'),
  source: string,
  tool: toolReading,
})
export const integrationBinding = object({
  point: string,
  channel: oneOf('command', 'person', 'client-tool', 'repository-skill', 'none'),
  source: string,
  tool: optional(toolReading),
  value: optional(string),
  change: optional(string),
})
export const recipeProposal = object({
  recipe: string,
  evidence: array(string),
  unbound: array(string),
  command: string,
})
