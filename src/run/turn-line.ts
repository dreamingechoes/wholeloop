// How a finished turn reads. The report of a run, the factory report and wl log tell it the same way.
import type { headlessTurn, refusedLooks, refusedReads } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import type { RunEvent } from '../state/events.js'
import { choiceName } from './choice.js'

/** What a turn did. What it cost, and what was seen after what it did, are not work of its own. */
export const recordedBy = (records: readonly RunEvent[]) =>
  records
    .map(({ type }) => type)
    .filter((type) => !type.startsWith('headless.') && type !== 'factory.seen')

/** The turn went on after these, so they say what it cost and ask nothing of the person. */
export function looksLine({
  count,
  first,
  checks = 0,
  starts = 0,
  commits = 0,
  scripts = 0,
}: Value<typeof refusedLooks>) {
  const looks = count - checks - starts - commits - scripts
  const parts = [
    ...(looks ? [`${looks} refused ${looks === 1 ? 'look' : 'looks'} at the repository`] : []),
    ...(checks ? [`${checks} refused project ${checks === 1 ? 'check' : 'checks'}`] : []),
    ...(starts ? [`${starts} refused ${starts === 1 ? 'start' : 'starts'} of the app`] : []),
    ...(commits ? [`${commits} refused ${commits === 1 ? 'commit' : 'commits'}`] : []),
    ...(scripts ? [`${scripts} refused ${scripts === 1 ? 'script' : 'scripts'}`] : []),
  ]
  return `${parts.join(', ').replace(/, (?=[^,]*$)/, ' and ')}, first ${first}.`
}

/** How many looks a client refused without stopping the run. */
export const readsLine = ({ count, first }: Value<typeof refusedReads>) =>
  `The client refused ${count} ${count === 1 ? 'read or search' : 'reads or searches'}, first ${first}, and the run went on.`

const turnName = (
  turn: Pick<
    Value<typeof headlessTurn>,
    'step' | 'review' | 'reserves' | 'angle' | 'refutes' | 'corrected' | 'interrupted'
  >,
) =>
  `${turn.reserves ? `reserved checks${turn.reserves === 'rules' ? '' : ', second look'}` : turn.review ? 'review' : turn.step}${turn.angle ? `, ${turn.refutes ? 'second look at ' : ''}${turn.angle}` : ''}${turn.corrected ? ', corrected' : ''}${turn.interrupted ? ', interrupted' : ''}`

/** What the turn left recorded, what it ran with and what it cost. */
export function turnLine(turn: Value<typeof headlessTurn>) {
  const recorded =
    turn.recorded.join(', ') ||
    (turn.reserves ? 'read the plan' : turn.review ? 'read the build' : 'no recorded step')
  const client = turn.client
    ? `${choiceName({ client: turn.client, model: turn.model ?? null })}${turn.insteadOf ? ` instead of ${choiceName(turn.insteadOf)}` : ''}${turn.environment ? ` in ${turn.environment}` : ''}, `
    : ''
  const allowance = turn.allowance
    ? ', all it was allowed, because the client recorded no usage'
    : ''
  return `${turnName(turn)}: ${recorded} (${client}${turn.seconds}s, ${turn.tokens ?? 'unknown'} output tokens${allowance}).${turn.denied ? ` The client refused ${turn.denied}.` : ''}${turn.looks ? ` ${looksLine(turn.looks)}` : ''}${turn.reads ? ` ${readsLine(turn.reads)}` : ''}`
}
