// What a published plan left where the team works: one item for the milestone and one per slice.
import { array, number, object, oneOf, optional, string } from './schema.js'

export const publishedItem = object({
  /** Absent for the milestone. */
  slice: optional(string),
  title: string,
  /** A fingerprint of the title and the text that wl wrote. */
  text: string,
  /** A prepared file is not proof that anybody created the item. */
  evidence: oneOf('observed', 'prepared'),
  number: optional(number),
  url: optional(string),
  file: optional(string),
})
export const publication = object({
  destination: string,
  milestone: optional(publishedItem),
  issues: array(publishedItem),
})

export const publicationDestination = object({
  channel: oneOf('host', 'command', 'client-tool', 'repository-skill', 'person'),
  host: optional(oneOf('github', 'gitlab')),
  url: optional(string),
  source: optional(string),
})
