// The files in schemas/ are a distribution of the same contracts used by the CLI and the store.

import eventV1 from '../../schemas/event@1.json' with { type: 'json' }
import eventV2 from '../../schemas/event@2.json' with { type: 'json' }
import { conventionSchema } from './conventions.js'
import { eventSchema, eventSchemaName } from './events.js'
import { recipeSchema } from './integrations.js'
import { outputSchemas } from './output.js'
import type { Schema } from './schema.js'

function namedOutput(name: string, schema: Schema): Schema {
  if ('anyOf' in schema) return { anyOf: schema.anyOf.map((variant) => namedOutput(name, variant)) }
  if (!('type' in schema) || schema.type !== 'object')
    throw new Error(`The output of ${name} must be a JSON object.`)
  return {
    ...schema,
    properties: { schema: { const: name }, ...schema.properties },
    required: ['schema', ...schema.required],
  }
}

/**
 * Every file of schemas/ by its name, made from the contracts that the code uses. Earlier versions stay
 * as published because there are still readers of the old records.
 */
export function publishedSchemas() {
  const entries = Object.entries(outputSchemas).map(
    ([name, schema]) => [name, namedOutput(name, schema)] as const,
  )
  return {
    ...Object.fromEntries(
      [
        ...entries,
        [eventSchemaName, eventSchema] as const,
        ['wholeloop/recipe@1', recipeSchema] as const,
        ['wholeloop/convention@1', conventionSchema] as const,
      ].map(([name, schema]) => [
        `${name.slice('wholeloop/'.length)}.json`,
        { $schema: 'https://json-schema.org/draft/2020-12/schema', title: name, ...schema },
      ]),
    ),
    'event@2.json': eventV2 as unknown as Schema & { title: string; $schema: string },
    'event@1.json': eventV1 as unknown as Schema & { title: string; $schema: string },
  }
}
