// What a routine found, where each proposal stands and what a grant lets the factory start.
import { array, nullable, number, object, optional, record, string } from './schema.js'

const origin = {
  routine: string,
  item: string,
  /** The policy that let the factory start it. Absent when the person did. */
  policy: optional(string),
}
/** The proposal that a run started from. */
export const maintenanceOrigin = object(origin)

/**
 * The proposal that a run started from, as the state of the run keeps it, with the moment it
 * started.
 */
export const maintenanceRun = object({ ...origin, at: string })
export const proposalFields = {
  id: string,
  title: string,
  body: string,
  url: optional(string),
  /** When a routine first reported it. */
  foundAt: string,
}
export const proposal = object(proposalFields)
export const routineRecord = object({
  /** The last time it was read, also when it failed. */
  readAt: string,
  /** Fingerprint of the command that was read. */
  command: string,
  /** Why the last reading failed. The proposals are from the one before. */
  problem: optional(string),
  items: array(proposal),
  dismissed: array(object({ id: string, title: string, at: string, reason: string })),
  /** Runs whose request the host reported as merged, before anybody released them. */
  merged: optional(array(string)),
})
export const maintenanceState = object({ routines: record(routineRecord) })

/** A routine the person let the factory start by itself, with the command it had then. */
export const maintenanceGrant = object({ routine: string, limit: number, command: string })
export const maintenanceUse = object({
  routine: string,
  limit: number,
  /** Runs that the factory started in the last seven days. */
  started: number,
  /** Runs of the routine that are unfinished or in a draft. */
  waiting: number,
  /** Why the factory starts nothing from it. */
  stopped: optional(string),
})

export const proposalStanding = object({
  id: string,
  title: string,
  url: optional(string),
  foundAt: optional(string),
  /** The run that was started from it. */
  slug: optional(string),
  pullRequest: optional(string),
  /** Why it was dismissed. */
  reason: optional(string),
})
export const routineReport = object({
  routine: string,
  readAt: nullable(string),
  problem: optional(string),
  open: array(proposalStanding),
  started: array(proposalStanding),
  dismissed: array(proposalStanding),
})
export const maintenanceSummary = object({
  open: number,
  /** The oldest reading of the bound routines. Null while one was never read. */
  readAt: nullable(string),
})
