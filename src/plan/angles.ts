// The questions a plan is reviewed with before anybody approves it (#527). wl plan check proves the
// form of the text; these ask what only somebody who reads it can tell.
import type { Angle } from '../review/angles.js'

const ABOUT: Record<string, string> = {
  criteria: 'Has criteria that can fail, that agree and that only the wanted result meets',
  scope: 'Covers what was asked, and only that, with no decision taken in silence',
  facts: 'Says what is true in the code today, and what else uses what it changes',
}
const BUILT_IN: Record<string, string> = {
  criteria: `Can each acceptance criterion fail, and do they agree with each other?

- Read the criteria in pairs, and each one against the goal, the context and what is out of scope. Look for two sentences that cannot both be true.
- For each criterion, think of a result that should fail it. Look for one that every result passes, or whose check would not see the difference.
- Think of a change that nobody wants and that passes all of them. If there is one, name it and the criterion that is missing.
- Another way to write a criterion is not a finding.`,
  scope: `Does the document cover what was asked, and only that?

- Compare each thing that was asked with the criteria. Look for one that no criterion covers and that the document does not leave out on purpose.
- Look for work that nobody asked for.
- When it lists slices, each one becomes an issue that somebody takes with nothing else in front of them. Look for one that they would build wrong because its Why, Leaves out or Risk line is missing.
- Look for a decision that changes what somebody sees or keeps, and that the document takes in silence or leaves to whoever builds it.
- What the document leaves out with a reason, or gives as a decision of the person, is decided.`,
  facts: `Is what the document says about today true in the code, and does it know what else the change touches?

- Find each sentence about how something works today, and each file, function and setting that it names. Compare it with the code. The note names the file and the line that show something else.
- Find what else uses the thing that it changes: callers, tests, documents and saved data. Look for one that would be left wrong or broken and that the document does not mention.
- A sentence marked as an assumption is a finding only when the code shows that it is false.`,
}

export const PLAN_ANGLE_NAMES = Object.keys(BUILT_IN)
export const DEFAULT_PLAN_ANGLES = PLAN_ANGLE_NAMES.join(',')
/** A spec is short, so what two rounds do not settle is usually a question for the person. */
export const DEFAULT_PLAN_ROUNDS = 2

/**
 * One of the questions that come with `wl`, or null. A file of the repository can have others,
 * which are read elsewhere.
 */
export const planAngleNamed = (name: string): Angle | null =>
  Object.hasOwn(BUILT_IN, name)
    ? { name, about: ABOUT[name] ?? '', question: BUILT_IN[name] ?? '', source: 'built-in' }
    : null
