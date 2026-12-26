// The story of one change for somebody who has no records of wl (#685). A file carries it to people,
// and a script or a check of that file reads the same object.
import { array, boolean, nullable, number, object, oneOf, optional, string } from './schema.js'
import { strings, workType } from './shared.js'
import { viewCost, viewResult } from './view.js'

/** How a criterion is checked. A reader matches it by its name, and never runs what it says. */
const proofCheck = object({ kind: oneOf('test', 'command', 'app', 'person'), name: string })
export const proofCriterion = object({
  text: string,
  /**
   * `proven` needs both: it holds with the change, and it did not without it. Everything else that
   * holds says why it is less than that.
   */
  state: oneOf(
    'proven',
    'held before',
    'not compared',
    'met for a person',
    'not met',
    'left to a person',
    'not proven',
  ),
  checks: array(proofCheck),
  /** What was seen with the change, and what was seen without it. */
  result: string,
  without: optional(string),
})
/** A file of the change. The ids are those of Git, so another clone can compare its own. */
export const proofFile = object({
  path: string,
  status: oneOf('added', 'modified', 'deleted', 'type changed'),
  added: nullable(number),
  removed: nullable(number),
  before: nullable(string),
  after: nullable(string),
})
export const proofNote = object({
  kind: oneOf(
    'altered check',
    'beyond the plan',
    'other commit',
    'decided alone',
    'criteria',
    'spec changed',
    'task changed',
    'accepted finding',
    'finding kept',
    'accepted check',
    'place',
  ),
  text: string,
  why: optional(string),
})
export const proofReview = object({
  /** Whether it reached what it needed. Absent when nothing was asked of it. */
  passed: optional(boolean),
  rounds: number,
  angles: array(
    object({
      angle: string,
      score: nullable(number),
      minimum: optional(number),
      by: optional(string),
    }),
  ),
  reader: oneOf('another model', 'the model that built it', 'not known'),
  builder: optional(strings),
  /** What a person who read these files said. */
  person: optional(oneOf('nothing to correct', 'something to correct')),
})
export const proofDecision = object({
  step: oneOf('spec', 'result', 'ready', 'integrate', 'merge', 'release', 'expose', 'learn'),
  /** `settings` is a step that the settings of the repository let pass without anybody. */
  by: oneOf('person', 'policy', 'settings', 'not known'),
  at: optional(string),
  text: string,
  /** What the policy allowed, when that is still known. */
  allowed: optional(string),
  /** Why a person took back what the policy had decided. */
  replaced: optional(string),
  /** What was seen after it, for a step that others see. */
  seen: optional(string),
})
/** How many things of each kind are not in the object. */
export const proofLeft = object({
  paths: number,
  names: number,
  addresses: number,
  secrets: number,
  /** Checks whose output is kept and not shown. */
  outputs: number,
})
export const proofReport = object({
  /** The version that wrote it. */
  wl: string,
  written: string,
  /** The last thing that its record says. */
  recorded: string,
  run: string,
  slug: string,
  title: string,
  kind: workType,
  commit: string,
  tree: nullable(string),
  /** Whether the checks passed on exactly the files of that commit. */
  checked: boolean,
  /** When they did. */
  checkedAt: optional(string),
  /** The commit that brought it to its branch, when the record knows it. */
  merged: optional(string),
  request: optional(object({ name: string, number: number })),
  asked: optional(string),
  criteria: array(proofCriterion),
  checks: array(
    object({
      name: string,
      passed: boolean,
      location: optional(string),
      /** The end of what it printed, only when it was asked for. */
      output: optional(string),
    }),
  ),
  /** The rules that whoever built the change did not see. */
  reserved: optional(array(object({ rule: string, passed: boolean, accepted: optional(string) }))),
  reservedNote: optional(string),
  notes: array(proofNote),
  /** What was seen after something that wl did, when it was not what it asked for. */
  different: optional(strings),
  review: optional(proofReview),
  decisions: array(proofDecision),
  /** What is known after its merge, the oldest first, and what its numbers say. */
  after: optional(
    object({ said: strings, result: optional(viewResult), decision: optional(string) }),
  ),
  files: array(proofFile),
  cost: viewCost,
  /** What the record does not say, in a sentence for each. */
  unknown: strings,
  left: proofLeft,
})
