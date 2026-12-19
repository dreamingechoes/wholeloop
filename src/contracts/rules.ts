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
  applies: optional(array(string)),
  knowledgeKind: optional(oneOf('design', 'writing', 'repository', 'templates')),
  precedence: optional(array(string)),
})

const declaration = object({ file: string, value: string })

export const ruleConflict = object({
  rule: string,
  chosen: declaration,
  other: declaration,
  reason: oneOf('repository order', 'approval guarantee'),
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

export const unreadRule = object({ file: string, text: string, possibleConflict: optional(string) })
