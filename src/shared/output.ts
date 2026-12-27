// Every command prints either short human text or one object from the public JSON contracts.
import type { OutputName, OutputPayload } from '../contracts/output.js'
import type { Io } from './io.js'

// Named values and spreads bypass excess-property checks, including inside arrays and branches.
type Undeclared<P, Contract> = P extends unknown
  ? [MatchingContract<P, Contract>] extends [never]
    ? P
    : never
  : never

type MatchingContract<P, Contract> = Contract extends unknown
  ? P extends Contract
    ? [UndeclaredFields<P, Contract>] extends [never]
      ? Contract
      : never
    : never
  : never

// Inferred union branches can include absent fields typed as undefined. JSON omits them.
type JsonKeys<P> = { [K in keyof P]-?: P[K] extends undefined ? never : K }[keyof P]

type UndeclaredFields<P, Contract> = P extends readonly (infer Item)[]
  ? Contract extends readonly (infer Expected)[]
    ? Undeclared<Item, Expected>
    : never
  : P extends object
    ?
        | Exclude<JsonKeys<P>, keyof Contract>
        | {
            [K in JsonKeys<P> & keyof Contract]-?: Undeclared<P[K], Contract[K]>
          }[JsonKeys<P> & keyof Contract]
    : never

type UnmatchedSchema<N extends OutputName, P> = N extends unknown
  ? [Undeclared<P, OutputPayload<N>>] extends [never]
    ? never
    : N
  : never

/**
 * Print one object for a script. The compiler refuses a field that the published contract does not
 * have, so an output cannot change without its schema.
 */
export function printJson<N extends OutputName, P extends NoInfer<OutputPayload<N>>>(
  io: Io,
  schema: N,
  payload: P & NoInfer<[UnmatchedSchema<N, P>] extends [never] ? unknown : never>,
): void {
  io.out(JSON.stringify({ schema, ...payload }, null, 2))
}
