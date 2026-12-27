// Public CLI contracts describe the values at the wire boundary (#311). Command and projection
// types may evolve internally, but an existing schema keeps the meanings already published.
// Each area has its own file, and this one only joins them.

import { buildOutputs } from './output/build.js'
import { checkOutputs } from './output/check.js'
import { costOutputs } from './output/cost.js'
import { discoverOutputs } from './output/discover.js'
import { factoryOutputs } from './output/factory.js'
import { goalOutputs } from './output/goal.js'
import { learnOutputs } from './output/learn.js'
import { planOutputs } from './output/plan.js'
import { pullRequestOutputs } from './output/pull-request.js'
import { reviewOutputs } from './output/review.js'
import { settingsOutputs } from './output/settings.js'
import { setupOutputs } from './output/setup.js'
import { statusOutputs } from './output/status.js'
import type { Value } from './schema.js'

export const outputSchemas = {
  ...buildOutputs,
  ...checkOutputs,
  ...settingsOutputs,
  ...setupOutputs,
  ...costOutputs,
  ...discoverOutputs,
  ...goalOutputs,
  ...learnOutputs,
  ...reviewOutputs,
  ...pullRequestOutputs,
  ...factoryOutputs,
  ...planOutputs,
  ...statusOutputs,
}

export type OutputName = keyof typeof outputSchemas
export type OutputPayload<N extends OutputName> = Value<(typeof outputSchemas)[N], true>
export type JsonOutput<N extends OutputName> = N extends OutputName
  ? OutputPayload<N> & { schema: N }
  : never
