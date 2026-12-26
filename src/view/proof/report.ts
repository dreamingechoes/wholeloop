// The parts of a proof, under the names that its modules use.

import type { proofReport } from '../../contracts/proof.js'
import type { proofCheckReport } from '../../contracts/proof-check.js'
import type { Value } from '../../contracts/schema.js'

export type Proof = Value<typeof proofReport>
export type ProofCriterion = Proof['criteria'][number]
export type ProofNote = Proof['notes'][number]
export type ProofDecision = Proof['decisions'][number]
export type ProofFile = Proof['files'][number]
export type ProofReview = NonNullable<Proof['review']>
export type ProofCheck = Value<typeof proofCheckReport>
