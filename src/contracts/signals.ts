// What a source of failures reported, what wl did with it and what became of its fix. A source can hold
// the words of strangers, so whatever has no field here is never recorded.
import {
  array,
  boolean,
  literal,
  nullable,
  number,
  object,
  oneOf,
  optional,
  record,
  string,
} from './schema.js'
import { actionSeen } from './seen.js'
import { strings } from './shared.js'

const origin = {
  source: string,
  item: string,
  /** Its tracker item is a real one of the team, and not only the signal. */
  task: optional(literal(true)),
  /** The policy that started it (#552). */
  policy: optional(string),
  /** Fingerprint of what the signal said, to know when it says something new. */
  evidence: optional(string),
}
/** The signal that a run started from. */
export const signalOrigin = object(origin)

/**
 * The signal that a run started from, as the state of the run keeps it, with the moment it started.
 */
export const signalRun = object({ ...origin, at: string })

const fields = {
  id: string,
  title: string,
  count: optional(number),
  people: optional(number),
  firstSeen: optional(string),
  lastSeen: optional(string),
  location: optional(string),
  url: optional(string),
  labels: optional(strings),
  /** The task that it already has. */
  task: optional(string),
}
export const signal = object({
  ...fields,
  details: optional(string),
  /** When a reading first had it. */
  foundAt: string,
})
/** What wl sent, or was about to send, so an interrupted attempt is looked for and not repeated. */
export const signalTask = object({
  id: string,
  kind: oneOf('created', 'queued'),
  state: oneOf('sending', 'done'),
  /** Names this attempt in the task itself, where only the host can read it. */
  mark: string,
  created: string,
  /** The last attempt, which counts for its day. */
  at: string,
  title: string,
  url: optional(string),
  /** What was seen after it was made. */
  seen: optional(actionSeen),
})
/** A change that corrected a signal, from its release on. */
export const signalFix = object({
  id: string,
  run: string,
  slug: string,
  at: string,
  url: optional(string),
  /** The last time that the failure was seen after the release. */
  seen: optional(string),
  stopped: optional(string),
  returned: optional(string),
})
export const signalSource = object({
  readAt: string,
  /** Fingerprint of the command that was read. */
  command: string,
  /** Why the last reading failed. The signals are from the one before. */
  problem: optional(string),
  items: array(signal),
  tasks: array(signalTask),
  fixes: array(signalFix),
  dismissed: array(
    object({ id: string, title: string, at: string, reason: string, until: optional(string) }),
  ),
  /** The text that the person was shown before they sent it. */
  shown: optional(object({ id: string, digest: string })),
})
export const signalsState = object({ sources: record(signalSource) })

/** The sources that a grant lets the factory read, each with the command and the rules it had. */
export const signalGrant = object({
  source: string,
  command: string,
  /** How many corrections it may start in seven days. Without it, it only reads (#552). */
  limit: optional(number),
})
export const signalUse = object({
  source: string,
  limit: number,
  started: number,
  waiting: number,
  stopped: optional(string),
})
/** Why there is no correction: nobody could make the failure happen. */
export const unreproduced = object({ tried: string, missing: string })

export const signalStanding = object({
  ...fields,
  foundAt: string,
  /** The run that corrects it. */
  slug: optional(string),
  pullRequest: optional(string),
  /** It came back after this change had corrected it. */
  returned: optional(object({ slug: string, at: string, url: optional(string) })),
  /** Work on it that ended without a change. Only the person starts another. */
  ended: optional(object({ slug: string, reason: string })),
  /** Nobody could reproduce it in the work that has it. */
  unreproduced: optional(unreproduced),
  /** Set while nobody knows whether its task was created. */
  uncertain: optional(literal(true)),
})
export const sourceReport = object({
  source: string,
  channel: oneOf('command', 'client-tool', 'repository-skill', 'person'),
  readAt: nullable(string),
  problem: optional(string),
  when: optional(string),
  ignore: optional(string),
  /** The ones that a rule chose, those that matter most first. */
  deserve: array(signalStanding),
  /** Those that no rule chose. Without a rule for the source, all of them are here. */
  others: array(signalStanding),
  ignored: number,
  /** What became of the released corrections. */
  fixes: optional(
    array(
      object({
        id: string,
        slug: string,
        at: string,
        state: oneOf('watching', 'goes on', 'stopped', 'came back'),
        url: optional(string),
      }),
    ),
  ),
  dismissed: array(object({ id: string, title: string, reason: string, until: optional(string) })),
})
export const signalsReport = object({
  action: oneOf('list', 'propose', 'create'),
  sources: array(sourceReport),
  notes: strings,
})
export const signalItem = object({
  source: string,
  standing: oneOf('open', 'dismissed', 'shown', 'sent'),
  signal: signalStanding,
  title: string,
  body: string,
  destination: optional(string),
  public: optional(boolean),
  url: optional(string),
})
/** Which rule decided, and with which values. */
export const signalExplained = object({
  id: string,
  found: array(
    object({
      source: string,
      title: string,
      deserves: boolean,
      why: string,
      when: optional(string),
      ignore: optional(string),
    }),
  ),
})
export const signalsSummary = object({
  /** Those that deserve a task and have none. */
  open: number,
  readAt: nullable(string),
})
