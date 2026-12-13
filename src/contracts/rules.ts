// Rule sources are additive in the step outputs and share a shape with doctor and inventory.
import { array, literal, object, oneOf, optional, string } from './schema.js'

export const repositoryRule = object({
  kind: oneOf(
    'guidance',
    'contribution',
    'template',
    'commit convention',
    'commit hook',
    'ownership',
    'skill',
  ),
  file: string,
  name: optional(string),
  description: optional(string),
  clients: optional(array(string)),
})

export const preparation = object({
  point: string,
  skill: string,
  file: string,
  hash: string,
  evidence: literal('prepared by repository skill'),
})

export const skillHandoff = object({
  point: string,
  skill: string,
  instructions: string,
  file: string,
  record: string,
})
