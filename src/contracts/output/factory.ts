// What the commands that work with nobody there print: runs, the factory, policies and their work.

import {
  answerReport,
  factoryAccept,
  factoryNext,
  factoryReport,
  factoryServiceCheck,
  factoryServiceReport,
} from '../factory.js'
import { policyEnough } from '../forecast.js'
import { goalUse } from '../goal.js'
import { headlessReport, stepChoice } from '../headless.js'
import { isolationTrial } from '../isolation.js'
import { maintenanceUse, proposalFields, routineReport } from '../maintenance.js'
import {
  laterRecordFields,
  policyRecordFields,
  policySummaryFields,
  policyTokens,
  policyUsage,
  policyVariables,
  reviewEvidence,
} from '../policy.js'
import { rehearsal, rehearsalStanding } from '../rehearsal.js'
import { array, boolean, literal, number, object, oneOf, optional, string } from '../schema.js'
import { actionSeenRecord } from '../seen.js'
import { difficultyLevel } from '../shared.js'
import { signalExplained, signalItem, signalsReport, signalUse } from '../signals.js'
import { run } from './common.js'

export const factoryOutputs = {
  'wholeloop/run@1': headlessReport,
  'wholeloop/factory@1': factoryReport,
  'wholeloop/factory-next@1': factoryNext,
  'wholeloop/factory-accept@1': factoryAccept,
  'wholeloop/factory-service@1': factoryServiceReport,
  'wholeloop/factory-service-check@1': factoryServiceCheck,
  'wholeloop/answer@1': answerReport,
  'wholeloop/policy@1': object({
    ...policySummaryFields,
    /** Nothing was granted: this is what the same command would grant. */
    preview: optional(literal(true)),
    usage: policyUsage,
    /** How the limit of tokens is held, with the clients that are chosen now. */
    tokens: optional(policyTokens),
    reach: optional(
      object({
        points: array(object({ point: string, delegated: boolean, detail: string })),
        endpoint: string,
      }),
    ),
    maintenance: optional(array(maintenanceUse)),
    signals: optional(array(signalUse)),
    goals: optional(array(goalUse)),
    variables: optional(policyVariables),
    /** After a grant: how many items a day it is enough for, like the last ones. */
    enough: optional(policyEnough),
    /** The last trial of the environment that the policy requires. */
    isolation: optional(isolationTrial),
    /** The two turns that write the checks which a builder does not see, when some work gets them. */
    reserving: optional(
      object({
        required: boolean,
        for: array(difficultyLevel),
        limit: number,
        writer: stepChoice,
        reader: stepChoice,
        sameModel: optional(literal(true)),
        usually: string,
      }),
    ),
    /** The last trial of this policy in an invented project, and what changed since then. */
    rehearsal: optional(rehearsalStanding),
  }),
  'wholeloop/maintenance@1': object({ routines: array(routineReport) }),
  'wholeloop/maintenance-item@1': object({
    routine: string,
    standing: oneOf('open', 'dismissed'),
    ...proposalFields,
  }),
  'wholeloop/signals@1': signalsReport,
  'wholeloop/signal@1': signalItem,
  'wholeloop/signal-explained@1': signalExplained,
  'wholeloop/policy-rehearsal@1': rehearsal,
  'wholeloop/policy-report@1': object({
    ...policySummaryFields,
    decisions: array(object({ slug: string, ...policyRecordFields })),
    /** What it decided once a pull request was ready. */
    later: optional(array(object({ slug: string, ...laterRecordFields }))),
    /** What each change of the policy did that others see, and what was seen after it. */
    seen: optional(array(object({ slug: string, seen: actionSeenRecord }))),
  }),
  'wholeloop/policy-review@1': object({ ...run, review: reviewEvidence }),
}
