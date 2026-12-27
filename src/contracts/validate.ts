// Validate the contract vocabulary at the store boundary, before projection can use an event.
import type { Schema, Value } from './schema.js'

/** The same answer as `valid`, and TypeScript knows the type of the value after it. */
export function matches<const S extends Schema>(schema: S, value: unknown): value is Value<S> {
  return valid(schema, value)
}

/**
 * Whether a value read from outside follows a contract. It says no without the reason, never
 * throws, and refuses a field that the contract does not name.
 */
export function valid(schema: Schema, value: unknown): boolean {
  if ('const' in schema) return value === schema.const
  if ('enum' in schema) return schema.enum.some((item) => item === value)
  if ('anyOf' in schema) return schema.anyOf.some((variant) => valid(variant, value))
  switch (schema.type) {
    case 'null':
      return value === null
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'string':
    case 'boolean':
      return typeof value === schema.type
    case 'array':
      return Array.isArray(value) && value.every((item) => valid(schema.items, item))
    case 'object':
      return (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value) &&
        Object.keys(value).length >= (schema.minProperties ?? 0) &&
        schema.required.every((name) => Object.hasOwn(value, name)) &&
        Object.entries(value).every(([name, item]) => {
          const field = schema.properties[name]
          return Object.hasOwn(schema.properties, name) && field !== undefined
            ? valid(field, item)
            : schema.additionalProperties !== false && valid(schema.additionalProperties, item)
        })
      )
  }
}
