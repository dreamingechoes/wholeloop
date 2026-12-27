// The contract vocabulary (#311) describes TypeScript values and their JSON Schema together.
// It uses only the keywords the event reader needs, so validation needs no runtime dependency.
type Scalar = string | number | boolean | null
export type Shape = { readonly [name: string]: Field }
type Field = Schema | readonly [Schema]

export type Schema =
  | { type: 'string' | 'number' | 'boolean' | 'null' }
  | { const: Scalar }
  | { enum: readonly Scalar[] }
  | { type: 'array'; items: Schema }
  | {
      type: 'object'
      properties: Readonly<Record<string, Schema>>
      required: readonly string[]
      additionalProperties: false | Schema
      minProperties?: number
    }
  | { anyOf: readonly Schema[] }

export const string = { type: 'string' } as const
export const number = { type: 'number' } as const
export const boolean = { type: 'boolean' } as const
export const nil = { type: 'null' } as const

/** Exactly this value, for a field that names its own schema or variant. */
export const literal = <const T extends Scalar>(value: T) => ({ const: value })

/** A value of a closed list. A reader of an earlier version refuses one that is added later. */
export const oneOf = <const T extends readonly Scalar[]>(...values: T) => ({ enum: values })

/** A list of any length, also empty, where each item follows the same schema. */
export const array = <const T extends Schema>(items: T) => ({ type: 'array' as const, items })

/**
 * A value that fits any of several schemas. The first one that fits is enough, so they do not need
 * to exclude each other.
 */
export const union = <const T extends readonly Schema[]>(...anyOf: T) => ({ anyOf })

/**
 * A field that can be missing. It is only for the fields of `object`, and it does not accept null.
 */
export const optional = <const T extends Schema>(schema: T) => [schema] as const

/** The field is always there, and null says that there is no value. */
export const nullable = <const T extends Schema>(schema: T) => union(schema, nil)

/**
 * An object with these fields and no others. A field is required unless it is `optional`, so one
 * that is added to a published contract has to be.
 */
export function object<const S extends Shape>(fields: S) {
  const properties: Record<string, Schema> = {}
  const required: string[] = []
  for (const [name, field] of Object.entries(fields)) {
    if (isOptional(field)) properties[name] = field[0]
    else {
      properties[name] = field
      required.push(name)
    }
  }
  return {
    type: 'object' as const,
    properties: properties as { [K in keyof S]: S[K] extends readonly [infer T] ? T : S[K] },
    required: required as (keyof S & string & RequiredKey<S>)[],
    additionalProperties: false as const,
  }
}

/** A map of named entries, such as a recipe's integration points. */
export const record = <const T extends Schema>(schema: T, minProperties = 0) => ({
  type: 'object' as const,
  properties: {},
  required: [] as const,
  additionalProperties: schema,
  minProperties,
})

function isOptional(field: Field): field is readonly [Schema] {
  return Array.isArray(field)
}

type RequiredKey<S extends Shape> = {
  [K in keyof S]-?: S[K] extends readonly [Schema] ? never : K
}[keyof S]

type ObjectValue<P, R, ReadonlyArrays extends boolean> = {
  -readonly [K in keyof P as K extends R ? K : never]: Value<P[K], ReadonlyArrays>
} & { -readonly [K in keyof P as K extends R ? never : K]?: Value<P[K], ReadonlyArrays> }

export type Value<S, ReadonlyArrays extends boolean = false> = S extends { const: infer T }
  ? T
  : S extends { enum: readonly (infer T)[] }
    ? T
    : S extends { anyOf: readonly (infer T)[] }
      ? Value<T, ReadonlyArrays>
      : S extends { type: 'object'; additionalProperties: infer T; minProperties: number }
        ? Record<string, Value<T, ReadonlyArrays>>
        : S extends { type: 'object'; properties: infer P; required: readonly (infer R)[] }
          ? ObjectValue<P, R, ReadonlyArrays>
          : S extends { type: 'array'; items: infer T }
            ? ReadonlyArrays extends true
              ? readonly Value<T, ReadonlyArrays>[]
              : Value<T, ReadonlyArrays>[]
            : S extends { type: 'string' }
              ? string
              : S extends { type: 'number' }
                ? number
                : S extends { type: 'boolean' }
                  ? boolean
                  : S extends { type: 'null' }
                    ? null
                    : never
