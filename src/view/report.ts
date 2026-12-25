// The parts of the published object, under the names that the modules of the view use.
import type { Value } from '../contracts/schema.js'
import type { viewCost, viewPhase, viewReport } from '../contracts/view.js'

export type ViewReport = Value<typeof viewReport>
export type ViewWork = ViewReport['work'][number]
export type ViewResult = ViewReport['results'][number]
export type ViewGoal = NonNullable<ViewReport['goals']>[number]
export type ViewFactory = ViewReport['factory'][number]
export type ViewPhase = Value<typeof viewPhase>
export type ViewCost = Value<typeof viewCost>
