// What every recorded event has, whatever it tells.
import type { Shape } from './schema.js'
import { literal, object, optional, string } from './schema.js'
import { clientSession } from './shared.js'

export const eventSchemaName = 'wholeloop/event@2'

/** An event with the fields of its type and the ones that all of them have. */
export function event<const T extends string, const F extends Shape>(type: T, fields: F) {
  return object({
    schema: literal(eventSchemaName),
    at: string,
    run: string,
    repo: string,
    session: optional(clientSession),
    type: literal(type),
    ...fields,
  })
}
