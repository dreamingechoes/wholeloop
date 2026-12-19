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
export const literal = <const T extends Scalar>(value: T) => ({ const: value })
export const oneOf = <const T extends readonly Scalar[]>(...values: T) => ({ enum: values })
export const array = <const T extends Schema>(items: T) => ({ type: 'array' as const, items })
export const union = <const T extends readonly Schema[]>(...anyOf: T) => ({ anyOf })
export const optional = <const T extends Schema>(schema: T) => [schema] as const
export const nullable = <const T extends Schema>(schema: T) => union(schema, nil)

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
