// Confirmations preserve what the person checked and the hearing evidence separately (#324).

import { boolean, literal, object, string } from './schema.js'
import { heard } from './shared.js'

export const personCheck = object({
  criterion: string,
  note: string,
  met: boolean,
  evidence: literal('checked by the person'),
  heard,
})
