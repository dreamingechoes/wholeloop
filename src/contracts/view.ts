// All the work of every project in one object (#600). A page or an app shows its sentences as they
// are, so every rule about what they say stays in wl.
import { recordedPhase } from './headless.js'
import {
  array,
  boolean,
  literal,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
} from './schema.js'
import { strings } from './shared.js'

/** The one thing to look at first. What is not known never says that something is not met. */
const viewReason = object({
  kind: oneOf(
    ...(['criterion', 'check', 'rule', 'finding', 'cannot run'] as const),
    ...(['question', 'decision', 'limit', 'error'] as const),
  ),
  state: oneOf(
    ...(['not met', 'failed', 'to correct', 'could not run'] as const),
    ...(['asks you', 'used up'] as const),
  ),
  text: string,
  /** What was seen instead, in one line. */
  now: optional(string),
  /** The part of what the check printed that says it. */
  lines: optional(strings),
  check: optional(string),
  attempt: optional(object({ number, of: optional(number) })),
})
/** The lines that a finding or the output of a check names. */
const viewWhere = object({
  file: string,
  from: optional(number),
  to: optional(number),
  /** The one that was named. */
  line: optional(number),
  lines: array(
    object({ line: nullable(number), mark: oneOf('added', 'removed', 'same'), text: string }),
  ),
  /** There are more, and only these are here. */
  cut: optional(literal(true)),
})
/** What the person is asked, or can do now, with commands that can be copied as they are. */
const viewAsk = object({
  question: string,
  why: optional(string),
  /** What to do, as the terminal says it. It can name more than the commands. */
  next: string,
  commands: strings,
  /** The rest is what a person needs to decide about a change (#687). */
  reason: optional(viewReason),
  before: optional(string),
  where: optional(viewWhere),
  /** The files of the change, when nothing names a place in them. */
  files: optional(strings),
  /** What the settings and the policy still allow. */
  left: optional(strings),
  /**
   * What wl accepts now. Each command says its project and the moment that this was read, so it does
   * nothing in another project or once the change went on.
   */
  can: optional(array(object({ text: string, command: string }))),
  /** The other reasons, one line each. */
  others: optional(strings),
  /** What could not be known, in sentences. */
  unknown: optional(strings),
})
export const viewPhase = object({
  name: oneOf('Discover', 'Define', 'Build', 'Release', 'Learn'),
  state: oneOf('done', 'current', 'stopped', 'not needed', 'not yet', 'not seen'),
  text: string,
})
const viewCriterion = object({
  text: string,
  state: oneOf('met', 'not met', 'not proven', 'for the person'),
  /** What proved it, or how it will be proven. */
  proof: string,
})
const viewReview = object({
  of: oneOf('plan', 'build'),
  passed: optional(boolean),
  angles: array(
    object({
      angle: string,
      /** Null when it had nothing to look at. */
      score: nullable(number),
      minimum: optional(number),
      /** Reviews of before the minimum do not say it. */
      by: optional(string),
    }),
  ),
})
export const viewCost = object({
  /** Not ready: reading it takes long, and the next look goes on where this one ended. */
  state: oneOf('known', 'partly known', 'unknown', 'not ready'),
  seconds: optional(number),
  /** Output tokens. */
  tokens: optional(number),
  steps: array(object({ step: string, seconds: number, tokens: nullable(number) })),
  reason: optional(string),
})
const viewWork = object({
  run: string,
  project: string,
  slug: string,
  title: string,
  kind: oneOf('initiative', 'problem', 'change', 'question'),
  group: oneOf('waiting', 'stopped', 'working', 'review', 'other'),
  since: string,
  /** The line of wl status. */
  says: string,
  /** Where the work is, when that line says something else. */
  state: optional(string),
  ask: optional(viewAsk),
  /** The action of wl next for it. */
  next: optional(object({ text: string, command: string })),
  phases: array(viewPhase),
  history: optional(array(recordedPhase)),
  criteria: array(viewCriterion),
  review: optional(viewReview),
  /** What it alters of the way it is checked. */
  altered: optional(strings),
  /** The rules that the builder did not see, and whether they hold (#682). */
  /** `accepted` is why the person took the change with one that failed. */
  reserved: optional(array(object({ rule: string, passed: boolean, accepted: optional(string) }))),
  /** What says how much they are worth, when no person read them (#684). */
  reservedNote: optional(string),
  /** What wl log tells of it, the oldest first. */
  story: array(object({ at: string, text: string })),
  cost: viewCost,
  pullRequest: optional(string),
  /** The initiative it is a part of, by its slug. */
  partOf: optional(string),
  /** The work that it goes on from, by its slug. */
  follows: optional(string),
  /** The run of the goal that it is an attempt of. */
  goal: optional(string),
  outside: optional(literal(true)),
  /** The folder of its project is not there. */
  missing: optional(literal(true)),
  /** What of its record cannot be read. The rest of the entry leaves that out. */
  unreadable: optional(strings),
})
const viewMetric = object({
  metric: string,
  kind: oneOf('adoption', 'guardrail'),
  before: nullable(number),
  after: nullable(number),
  unit: optional(string),
  target: string,
  /** Where the line of the target goes. Null when it has no number. */
  line: nullable(object({ limit: oneOf('at least', 'at most'), value: number })),
  met: nullable(boolean),
  evidence: optional(string),
  /** Why something of it is not known. */
  note: optional(string),
})
export const viewResult = object({
  run: string,
  project: string,
  slug: string,
  title: string,
  helped: oneOf('yes', 'no', 'not known yet'),
  /** The days after the release that the numbers are from. */
  day: optional(number),
  next: optional(string),
  decision: optional(string),
  metrics: array(viewMetric),
})
const viewGoal = object({
  run: string,
  project: string,
  slug: string,
  goal: string,
  state: oneOf('proposed', 'open', 'ended'),
  ended: optional(string),
  /** The line of wl goal. */
  says: string,
  metric: string,
  unit: optional(string),
  target: string,
  line: nullable(object({ limit: oneOf('at least', 'at most'), value: number })),
  /** The number when the person agreed it, and the last one that was read. */
  start: nullable(number),
  now: optional(nullable(number)),
  /** The first one first. Its value is what it reached, also when it was not proposed. */
  attempts: array(
    object({
      ...{ run: string, slug: string, title: string },
      result: oneOf('open', 'gain', 'none', 'unknown'),
      value: nullable(number),
      text: string,
    }),
  ),
})
const viewFactory = object({
  project: string,
  running: boolean,
  /** What it is doing, in the lines of wl status. */
  standing: strings,
  /** What it did since `since`, the oldest first. */
  since: string,
  did: array(object({ at: string, slug: string, text: string })),
  /** The turns of that time, the oldest first, with when each one started. */
  turns: optional(
    array(
      object({ at: string, slug: string, step: oneOf('plan', 'build', 'review'), seconds: number }),
    ),
  ),
  stopped: array(object({ slug: string, text: string, next: string })),
  /** What is used today of what the policy allows. */
  limits: array(
    object({
      name: oneOf('tasks', 'output tokens', 'seconds'),
      used: nullable(number),
      limit: number,
      /** Whether it is held, or how it can be passed. */
      held: optional(string),
    }),
  ),
  policy: optional(
    object({
      active: boolean,
      expiresAt: string,
      until: string,
      points: strings,
      kinds: strings,
      /** Its turns work on this computer as the person, who said it (#790). */
      withoutWalls: optional(literal(true)),
      /** One line for each goal that it may work for (#606). */
      goals: optional(strings),
      warning: optional(string),
    }),
  ),
  /** Why the rest of this project's part is not here. */
  problem: optional(string),
})
export const viewReport = object({
  readAt: string,
  /** How many things need the person, in all the projects. */
  needs: number,
  projects: array(
    object({ name: string, path: string, needs: number, missing: optional(literal(true)) }),
  ),
  work: array(viewWork),
  results: array(viewResult),
  goals: optional(array(viewGoal)),
  factory: array(viewFactory),
  /** Records that say nothing that can be shown, not even whose they are. */
  unreadable: optional(array(object({ run: string, problem: string }))),
})
